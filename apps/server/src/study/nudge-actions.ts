import type { StudyGoalConfig, StudySession } from "@neobuni/contracts";
import { addLocalDays, localDateInTimeZone, localDateTimeInTimeZone } from "@neobuni/core";
import { appendEvent, getGoal, getLatestStudyPlan, getStudyGoalConfig, getStudySession, updateStudySession, upsertStudyGoalConfig } from "@neobuni/db";
import { Effect } from "effect";

import { DiscordService } from "../integrations/discord";
import { FeishuService } from "../integrations/feishu";
import { QqService } from "../integrations/qq";
import { TelegramService } from "../integrations/telegram";
import type { StudyNudge, StudyNudgeAction } from "./nudge-service";
import { SNOOZE_MINUTES } from "./nudge-service";

const ACTIONS: StudyNudgeAction[] = ["skip", "snooze", "start", "tomorrow"];

export const parseNudgeCallback = (data: string): { action: StudyNudgeAction; sessionId: string } | null => {
  const match = data.match(/^st:([a-z]+):(.+)$/);
  if (!(match?.[1] && match[2])) {
    return null;
  }
  const action = match[1] as StudyNudgeAction;
  return ACTIONS.includes(action) ? { action, sessionId: match[2] } : null;
};
export const nudgeCallbackData = (action: StudyNudgeAction, sessionId: string): string => `st:${action}:${sessionId}`;
interface NudgeActionResult {
  ack: string;
  text: string;
}

const plusMinutes = (localDateTime: string, minutes: number): string => {
  const [date = "", clock = "00:00"] = localDateTime.split("T");
  const [hour = 0, minute = 0] = clock.split(":").map(Number);
  const total = hour * 60 + minute + minutes;
  const carry = Math.floor(total / (24 * 60));
  const rest = ((total % (24 * 60)) + 24 * 60) % (24 * 60);
  const nextDate = carry === 0 ? date : addLocalDays(date, carry);
  return `${nextDate}T${String(Math.floor(rest / 60)).padStart(2, "0")}:${String(rest % 60).padStart(2, "0")}`;
};

const applyAction = Effect.fnUntraced(function* (input: { action: StudyNudgeAction; now: Date; session: StudySession; timezone: string }) {
  const { action, now, session, timezone } = input;
  const nowLocalDateTime = localDateTimeInTimeZone(now, timezone).slice(0, 16);
  const plan = yield* getLatestStudyPlan({ goalId: session.goalId, status: "active" });
  const title = plan?.nodes.find((node) => node.id === session.planNodeId)?.title ?? "这一节课";
  if (action === "start") {
    if (session.status === "planned") {
      yield* updateStudySession({
        patch: { startedAt: session.startedAt ?? now.toISOString(), status: "in_progress" },
        sessionId: session.id,
      });
    }
    return { ack: "已就绪", text: `${title} · 已标记为进行中\n回到 Buni 的 Now 页面提交自检。` };
  }
  if (action === "snooze") {
    const snoozeUntil = plusMinutes(nowLocalDateTime, SNOOZE_MINUTES);
    yield* appendEvent(session.profileId, "study.reminder_snoozed", {
      goalId: session.goalId,
      sessionId: session.id,
      snoozeUntil,
    });
    return { ack: `${SNOOZE_MINUTES} 分钟后再提醒`, text: `${title} · 稍后提醒\n${snoozeUntil.slice(11, 16)} 会再提醒一次。` };
  }
  if (action === "tomorrow") {
    const scheduledFor = `${addLocalDays(localDateInTimeZone(now, timezone), 1)}T${session.scheduledFor.slice(11, 16)}`;
    yield* updateStudySession({
      patch: { rescheduledFrom: session.rescheduledFrom ?? session.scheduledFor, scheduledFor, status: "planned" },
      sessionId: session.id,
    });
    return { ack: "已改到明晚", text: `${title} · 已改到明晚\n${scheduledFor.slice(0, 10)} ${scheduledFor.slice(11, 16)} 再开始。` };
  }
  yield* updateStudySession({ patch: { status: "skipped" }, sessionId: session.id });
  return { ack: "已跳过", text: `${title} · 今晚跳过\n明天会重新安排。` };
});

const applyStudyNudgeAction = Effect.fn("study.applyNudgeAction")(function* (input: {
  action: StudyNudgeAction;
  now?: Date;
  profileId: string;
  sessionId: string;
}) {
  const session = yield* getStudySession(input.sessionId);
  if (!session || session.profileId !== input.profileId) {
    return null;
  }
  const config = yield* getStudyGoalConfig(session.goalId);
  if (!config) {
    return null;
  }
  const result = yield* applyAction({
    action: input.action,
    now: input.now ?? new Date(),
    session,
    timezone: config.timezone,
  });
  yield* appendEvent(input.profileId, "study.nudge_acted", {
    action: input.action,
    goalId: session.goalId,
    sessionId: session.id,
  });
  return result;
});

export const readStudyChannels = (config: StudyGoalConfig) => config.channels;

const bindStudyGoalChannel = Effect.fn("study.bindGoalChannel")(function* (input: { chatId: string; goalId: string; profileId: string }) {
  const goal = yield* getGoal(input.goalId);
  if (!goal || goal.profileId !== input.profileId) {
    return { bound: false, channels: [] };
  }
  const config = yield* getStudyGoalConfig(input.goalId);
  if (!config) {
    return { bound: false, channels: [] };
  }
  if (config.channels.some((channel) => channel.platform === "telegram" && channel.targetId === input.chatId)) {
    return { bound: true, channels: config.channels };
  }
  const channels = [
    ...config.channels,
    {
      platform: "telegram" as const,
      targetAlias: `study-${input.goalId.slice(-6)}`,
      targetId: input.chatId,
    },
  ].slice(-4);
  yield* upsertStudyGoalConfig({ config: { ...config, channels }, goalId: input.goalId, profileId: input.profileId });
  return { bound: true, channels };
});

const messageOf = (error: unknown): string =>
  error instanceof Error
    ? error.message
    : typeof error === "object" && error !== null && "message" in error && typeof error.message === "string"
      ? error.message
      : String(error);

const deliverStudyNudge = Effect.fn("study.deliverNudge")(function* (input: { channels: StudyGoalConfig["channels"]; nudge: StudyNudge; profileId: string }) {
  const [telegram, discord, feishu, qq] = yield* Effect.all([TelegramService, DiscordService, FeishuService, QqService], { concurrency: "unbounded" });
  const results = yield* Effect.forEach(
    input.channels,
    (channel) => {
      const { nudge, profileId } = input;
      const message = { text: nudge.text, type: "text" as const };
      const onError = (platform: string) => (error: unknown) => Effect.succeed({ error: `${platform}: ${messageOf(error)}`, ok: false as const });
      if (channel.platform === "telegram") {
        return telegram
          .sendMessage(profileId, {
            message,
            replyMarkup: nudge.sessionId
              ? {
                  inline_keyboard: [
                    nudge.buttons.map((button) => ({
                      callback_data: `st:${button.action}:${nudge.sessionId}`,
                      text: button.label,
                    })),
                  ],
                }
              : undefined,
            targetAlias: channel.targetAlias ?? undefined,
            targetId: channel.targetId ?? undefined,
          })
          .pipe(
            Effect.as({ ok: true as const }),
            Effect.catchTags({
              ConflictError: onError("telegram"),
              DbError: onError("telegram"),
              IntegrationError: onError("telegram"),
              IntegrationTimeoutError: onError("telegram"),
            })
          );
      }
      if (channel.platform === "discord") {
        return discord
          .sendMessage(profileId, {
            message,
            targetAlias: channel.targetAlias ?? undefined,
            targetId: channel.targetId ?? undefined,
          })
          .pipe(
            Effect.as({ ok: true as const }),
            Effect.catchTags({
              ConflictError: onError("discord"),
              DbError: onError("discord"),
              IntegrationError: onError("discord"),
              IntegrationTimeoutError: onError("discord"),
            })
          );
      }
      if (!channel.targetAlias) {
        return Effect.succeed({
          error: `${channel.platform}: ${channel.platform === "feishu" ? "Feishu" : "QQ"} reminders require a target alias`,
          ok: false as const,
        });
      }
      if (channel.platform === "feishu") {
        return feishu.sendMessage(profileId, { message, targetAlias: channel.targetAlias }).pipe(
          Effect.as({ ok: true as const }),
          Effect.catchTags({
            ConflictError: onError("feishu"),
            DbError: onError("feishu"),
            IntegrationError: onError("feishu"),
            IntegrationTimeoutError: onError("feishu"),
          })
        );
      }
      return qq.sendMessage(profileId, { message, targetAlias: channel.targetAlias }).pipe(
        Effect.as({ ok: true as const }),
        Effect.catchTags({
          ConflictError: onError("qq"),
          DbError: onError("qq"),
          IntegrationError: onError("qq"),
          IntegrationTimeoutError: onError("qq"),
        })
      );
    },
    { concurrency: 1 }
  );
  const errors = results.flatMap((result) => (result.ok ? [] : [result.error]));
  return { delivered: results.length - errors.length, errors };
});

export type { NudgeActionResult };
export { applyStudyNudgeAction, bindStudyGoalChannel, deliverStudyNudge };
