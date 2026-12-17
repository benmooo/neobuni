import { type StudyGoalConfig, ValidationError } from "@neobuni/contracts";
import { localClockInTimeZone, localDateInTimeZone, localDateTimeInTimeZone } from "@neobuni/core";
import {
  appendEvent,
  Database,
  type DbFailure,
  getLatestStudyPlan,
  getStudyGoalConfig,
  listActiveProfiles,
  listEvents,
  listGoals,
  listStudySessions,
} from "@neobuni/db";
import { Clock, Context, Effect, Layer } from "effect";

import { AppConfig, type StudyReminderConfig } from "../config";
import { runWorkerLoop } from "../effect/worker-loop";
import { DiscordService, type DiscordServiceShape } from "../integrations/discord";
import { FeishuService, type FeishuServiceShape } from "../integrations/feishu";
import { QqService, type QqServiceShape } from "../integrations/qq";
import { TelegramService, type TelegramServiceShape } from "../integrations/telegram";
import { buildStudyNudges, countNudgesOnDate, readNudgeSettings, type StudyNudge, type StudyNudgeEvent } from "./nudge-service";

interface DeliveryResult {
  delivered: number;
  errors: string[];
  failed: number;
}
interface DeliveryServices {
  discord: DiscordServiceShape;
  feishu: FeishuServiceShape;
  qq: QqServiceShape;
  telegram: TelegramServiceShape;
}
interface StudyReminderSweepInput {
  config?: StudyReminderConfig;
  now?: Date;
}
interface StudyReminderSweepResult {
  delivered: number;
  failed: number;
  goalCount: number;
  reminderCount: number;
}
interface StudyReminderWorkerShape {
  readonly runLoop: Effect.Effect<void>;
  readonly runSweep: (input?: StudyReminderSweepInput) => Effect.Effect<StudyReminderSweepResult, DbFailure>;
  readonly sendNudgeNow: (input: { channels: StudyGoalConfig["channels"]; nudge: StudyNudge; profileId: string }) => Effect.Effect<DeliveryResult>;
}

const isWithinQuietHours = (config: StudyGoalConfig, instant: Date): boolean => {
  if (!config.quietHours) {
    return false;
  }
  const clock = localClockInTimeZone(instant, config.timezone);
  const { start, end } = config.quietHours;
  return start <= end ? clock >= start && clock < end : clock >= start || clock < end;
};
const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : typeof error === "object" && error !== null && "message" in error ? String(error.message) : String(error);
interface ReplyMarkup {
  inline_keyboard: Array<Array<{ callback_data: string; text: string }>>;
}

const deliverText = (
  services: DeliveryServices,
  input: { channels: StudyGoalConfig["channels"]; noun: "reminders" | "digests"; profileId: string; replyMarkup?: ReplyMarkup; text: string }
) =>
  Effect.forEach(
    input.channels,
    (channel) =>
      Effect.gen(function* () {
        const message = { type: "text" as const, text: input.text };
        if (channel.platform === "telegram") {
          yield* services.telegram.sendMessage(input.profileId, {
            message,
            replyMarkup: input.replyMarkup,
            targetAlias: channel.targetAlias ?? undefined,
            targetId: channel.targetId ?? undefined,
          });
          return null;
        }
        if (channel.platform === "discord") {
          yield* services.discord.sendMessage(input.profileId, {
            message,
            targetAlias: channel.targetAlias ?? undefined,
            targetId: channel.targetId ?? undefined,
          });
          return null;
        }
        if (!channel.targetAlias) {
          return yield* Effect.fail(
            new ValidationError({ message: `${channel.platform === "feishu" ? "Feishu" : "QQ"} ${input.noun} require a target alias` })
          );
        }
        if (channel.platform === "feishu") {
          yield* services.feishu.sendMessage(input.profileId, { message, targetAlias: channel.targetAlias });
        } else {
          yield* services.qq.sendMessage(input.profileId, { message, targetAlias: channel.targetAlias });
        }
        return null;
      }).pipe(
        Effect.catchTags({
          ConflictError: (error) => Effect.succeed(`${channel.platform}: ${errorMessage(error)}`),
          DbError: (error) => Effect.succeed(`${channel.platform}: ${errorMessage(error)}`),
          IntegrationError: (error) => Effect.succeed(`${channel.platform}: ${errorMessage(error)}`),
          IntegrationTimeoutError: (error) => Effect.succeed(`${channel.platform}: ${errorMessage(error)}`),
          ValidationError: (error) => Effect.succeed(`${channel.platform}: ${errorMessage(error)}`),
        })
      ),
    { concurrency: 1 }
  ).pipe(
    Effect.map((results) => {
      const errors = results.filter((result): result is string => result !== null);
      return { delivered: results.length - errors.length, errors, failed: errors.length };
    })
  );

export class StudyReminderWorker extends Context.Service<StudyReminderWorker, StudyReminderWorkerShape>()("@neobuni/server/StudyReminderWorker") {
  static readonly layer: Layer.Layer<StudyReminderWorker, never, AppConfig | Database | DiscordService | FeishuService | QqService | TelegramService> =
    Layer.effect(
      StudyReminderWorker,
      Effect.gen(function* () {
        const database = yield* Database;
        const config = (yield* AppConfig).workers.studyReminder;
        const services: DeliveryServices = {
          telegram: yield* TelegramService,
          discord: yield* DiscordService,
          feishu: yield* FeishuService,
          qq: yield* QqService,
        };

        const deliver = (profileId: string, channels: StudyGoalConfig["channels"], nudge: StudyNudge) =>
          deliverText(services, {
            channels,
            noun: "reminders",
            profileId,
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
            text: nudge.text,
          });
        const sendNudgeNow = (input: { channels: StudyGoalConfig["channels"]; nudge: StudyNudge; profileId: string }) =>
          deliver(input.profileId, input.channels, input.nudge);

        const runSweep = Effect.fn("StudyReminderWorker.runSweep")(function* (input?: StudyReminderSweepInput) {
          const effectiveConfig = input?.config ?? config;
          if (!effectiveConfig.enabled) {
            return { delivered: 0, failed: 0, goalCount: 0, reminderCount: 0 };
          }
          const now = input?.now ?? new Date(yield* Clock.currentTimeMillis);
          const profiles = yield* listActiveProfiles();
          const profileResults = yield* Effect.forEach(
            profiles,
            (profile) =>
              Effect.gen(function* () {
                const totals = { goalCount: 0, reminderCount: 0, delivered: 0, failed: 0 };
                const goals = yield* listGoals(profile.id, "active");
                for (const goal of goals) {
                  const studyConfig = yield* getStudyGoalConfig(goal.id);
                  if (!studyConfig) {
                    continue;
                  }
                  totals.goalCount += 1;
                  if (studyConfig.channels.length === 0 || isWithinQuietHours(studyConfig, now)) {
                    continue;
                  }
                  const localDate = localDateInTimeZone(now, studyConfig.timezone);
                  const events = (yield* listEvents(profile.id)) as unknown as StudyNudgeEvent[];
                  const budget = effectiveConfig.maxPerDay - countNudgesOnDate(events, localDate, studyConfig.timezone);
                  if (budget <= 0) {
                    continue;
                  }
                  const plan = yield* getLatestStudyPlan({ goalId: goal.id, status: "active" });
                  if (!plan) {
                    continue;
                  }
                  const sessions = yield* listStudySessions(goal.id);
                  const nudges = buildStudyNudges({
                    config: studyConfig,
                    events,
                    leadMinutes: effectiveConfig.leadMinutes,
                    localDate,
                    nodes: plan.nodes,
                    nowLocalDateTime: localDateTimeInTimeZone(now, studyConfig.timezone),
                    sessions,
                    settings: readNudgeSettings(studyConfig),
                  }).slice(0, budget);
                  for (const nudge of nudges) {
                    const result = yield* deliver(profile.id, studyConfig.channels, nudge);
                    totals.reminderCount += 1;
                    totals.delivered += result.delivered;
                    totals.failed += result.failed;
                    yield* appendEvent(
                      profile.id,
                      result.delivered > 0 ? (nudge.kind === "session_due" ? "study.reminder_sent" : "study.nudge_sent") : "study.reminder_failed",
                      {
                        channels: studyConfig.channels.length,
                        dedupeKey: nudge.dedupeKey,
                        delivered: result.delivered,
                        errors: result.errors,
                        goalId: goal.id,
                        kind: nudge.kind,
                        planNodeId: nudge.planNodeId,
                        scheduledFor: nudge.scheduledFor,
                        sessionId: nudge.sessionId,
                        sessionIds: nudge.sessionIds,
                      }
                    );
                  }
                }
                return totals;
              }),
            { concurrency: 4 }
          );
          return profileResults.reduce(
            (total, result) => ({
              delivered: total.delivered + result.delivered,
              failed: total.failed + result.failed,
              goalCount: total.goalCount + result.goalCount,
              reminderCount: total.reminderCount + result.reminderCount,
            }),
            { delivered: 0, failed: 0, goalCount: 0, reminderCount: 0 }
          );
        });

        const runSweepBound = (input?: StudyReminderSweepInput) => runSweep(input).pipe(Effect.provideService(Database, database));
        const runLoop = config.enabled
          ? runWorkerLoop({ name: "study-reminder-worker", tickMs: config.tickMs, tick: runSweepBound({ config }).pipe(Effect.asVoid) })
          : Effect.logInfo("[buni/study-reminder-worker] disabled").pipe(Effect.asVoid);

        return StudyReminderWorker.of({ runSweep: runSweepBound, sendNudgeNow, runLoop });
      })
    );
}

const sendStudyNudgeNow = (input: { channels: StudyGoalConfig["channels"]; nudge: StudyNudge; profileId: string }) =>
  Effect.gen(function* () {
    const worker = yield* StudyReminderWorker;
    return yield* worker.sendNudgeNow(input);
  });
const runStudyReminderSweep = (input?: StudyReminderSweepInput) =>
  Effect.gen(function* () {
    const worker = yield* StudyReminderWorker;
    return yield* worker.runSweep(input);
  });

export type { DeliveryResult, DeliveryServices, StudyReminderConfig, StudyReminderSweepInput, StudyReminderSweepResult, StudyReminderWorkerShape };
export { deliverText, isWithinQuietHours, runStudyReminderSweep, sendStudyNudgeNow };
