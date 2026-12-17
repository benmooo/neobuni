import type { StudyGoalConfig, StudyNudgeKind, StudyNudgeSettings, StudyPlanNode, StudySession } from "@neobuni/contracts";
import { localDateInTimeZone, localDateTimeToEpoch } from "@neobuni/core";

export const PRE_WINDOW_MINUTES = 30;
export const WRAP_UP_MINUTES = 15;
export const STREAK_BREAK_DAYS = 2;
export const SNOOZE_MINUTES = 30;
export const MAX_UPCOMING_IN_NUDGE = 3;
export type StudyNudgeAction = "skip" | "snooze" | "start" | "tomorrow";

export interface StudyNudge {
  buttons: ReadonlyArray<{ action: StudyNudgeAction; label: string }>;
  dedupeKey: string;
  kind: StudyNudgeKind;
  planNodeId: string | null;
  scheduledFor: string | null;
  sessionId: string | null;
  sessionIds: string[];
  text: string;
}
export interface StudyNudgeEvent {
  createdAt: string;
  payload: Record<string, unknown>;
  type: string;
}
export interface StudyNudgeInput {
  config: StudyGoalConfig;
  events: StudyNudgeEvent[];
  leadMinutes: number;
  localDate: string;
  nodes: StudyPlanNode[];
  nowLocalDateTime: string;
  sessions: StudySession[];
  settings: StudyNudgeSettings;
}
export const DEFAULT_NUDGE_SETTINGS: StudyNudgeSettings = {
  dailyPlan: true,
  sessionDue: true,
  streakRecovery: true,
  reviewDue: true,
  wrapUp: true,
};
export const readNudgeSettings = (config: StudyGoalConfig | null | undefined): StudyNudgeSettings => ({ ...DEFAULT_NUDGE_SETTINGS, ...config?.nudges });
export const clockToMinutes = (clock: string): number => {
  const [hour, minute] = clock.split(":");
  return Number(hour) * 60 + Number(minute);
};
const clockOf = (localDateTime: string): string => localDateTime.slice(11, 16);
const dateOf = (localDateTime: string): string => localDateTime.slice(0, 10);
const minutesUntil = (target: string, from: string): number => (localDateTimeToEpoch(target) - localDateTimeToEpoch(from)) / 60_000;
const minutesSince = (from: string, to: string): number => (localDateTimeToEpoch(to) - localDateTimeToEpoch(from)) / 60_000;
const formatClock = (clock: string): string => (clock.length >= 5 ? clock.slice(0, 5) : clock);
export const nudgeSessionKey = (sessionId: string, scheduledFor: string): string => `session_due:${sessionId}:${scheduledFor}`;

export const deliveredNudgeKeys = (events: StudyNudgeEvent[]): Set<string> => {
  const keys = new Set<string>();
  for (const { payload, type } of events) {
    if (type === "study.nudge_sent" && typeof payload.dedupeKey === "string") {
      keys.add(payload.dedupeKey);
    } else if (type === "study.reminder_sent" && typeof payload.sessionId === "string" && typeof payload.scheduledFor === "string") {
      keys.add(nudgeSessionKey(payload.sessionId, payload.scheduledFor));
    }
  }
  return keys;
};

const BUDGET_EVENT_TYPES = new Set(["study.nudge_sent", "study.reminder_sent", "study.scout_sent"]);
export const countNudgesOnDate = (events: StudyNudgeEvent[], localDate: string, timezone: string): number =>
  events.filter((event) => BUDGET_EVENT_TYPES.has(event.type) && localDateInTimeZone(new Date(event.createdAt), timezone) === localDate).length;

export const activeSnoozeUntil = (events: StudyNudgeEvent[], sessionId: string, nowLocalDateTime: string): string | null => {
  let latest: string | null = null;
  for (const { payload, type } of events) {
    const until = payload.snoozeUntil;
    if (
      type === "study.reminder_snoozed" &&
      payload.sessionId === sessionId &&
      typeof until === "string" &&
      until > nowLocalDateTime &&
      (latest === null || until > latest)
    ) {
      latest = until;
    }
  }
  return latest;
};

const nodeTitle = (node: StudyPlanNode | undefined, fallback: string): string => node?.title ?? fallback;
const paperLabel = (paper: StudyPlanNode["paper"]): string =>
  paper === "comprehensive" ? "综合知识" : paper === "case" ? "案例分析" : paper === "essay" ? "论文" : "共享";
const buttons = (...items: readonly [StudyNudgeAction, string][]): StudyNudge["buttons"] => items.map(([action, label]) => ({ action, label }));
const sessionButtons = () => buttons(["start", "开始学习"], ["snooze", "30 分钟后"], ["tomorrow", "改到明晚"], ["skip", "今晚跳过"]);
const dayPlanButtons = () => buttons(["start", "开始第一节"], ["tomorrow", "改到明晚"], ["skip", "今晚跳过"]);
const wrapUpButtons = () => buttons(["start", "再补一节"], ["snooze", "30 分钟后"], ["skip", "今天到此为止"]);

const renderDailyPlan = (config: StudyGoalConfig, entries: Array<{ node: StudyPlanNode | undefined; session: StudySession }>, totalMinutes: number): string =>
  [
    `今天 ${formatClock(config.studyWindow.start)} 开始 · ${entries.length} 节 · ${totalMinutes} 分钟`,
    ...entries.map(({ node, session }, index) => `${index + 1}. ${nodeTitle(node, "学习内容")} · ${session.durationMinutes} 分钟`),
    "回复按钮即可开始，或稍后再说。",
  ].join("\n");
const renderSessionDue = (node: StudyPlanNode | undefined, session: StudySession): string =>
  [
    `${formatClock(session.scheduledFor.slice(11, 16))} · ${nodeTitle(node, "下一节课")}`,
    `${session.durationMinutes} 分钟${node?.paper ? ` · ${paperLabel(node.paper)}` : ""}`,
    "到点开始，或改到明晚。",
  ].join("\n");
const renderStreakRecovery = (entries: Array<{ node: StudyPlanNode | undefined; session: StudySession }>, missedDays: number): string => {
  const first = entries[0];
  return [
    `已经 ${missedDays} 天没有完成学习。`,
    `今晚 ${first ? Math.min(first.session.durationMinutes, 20) : 20} 分钟就够${first ? `：${nodeTitle(first.node, "下一节课")}` : ""}。`,
    "从最小的一步开始。",
  ].join("\n");
};
const renderReviewDue = (entries: Array<{ node: StudyPlanNode | undefined; session: StudySession }>, reviewCount: number): string =>
  [`复习到期 · ${reviewCount} 节需要回看`, entries[0] ? `先看：${nodeTitle(entries[0].node, "上一次的课")}` : null, "5 分钟自检，答 2 道就够。"]
    .filter((line): line is string => line !== null)
    .join("\n");
const renderWrapUp = (input: { doneMinutes: number; doneSessions: number; plannedSessions: number; totalMinutes: number }): string => {
  const remaining = Math.max(0, input.plannedSessions - input.doneSessions);
  return [
    `今天完成 ${input.doneSessions}/${input.plannedSessions} 节 · ${input.doneMinutes} 分钟。`,
    remaining > 0 ? `还差 ${remaining} 节，${input.totalMinutes} 分钟能补完。` : "今天的安排已经完成。",
    remaining > 0 ? "补一节，或今天到此为止。" : "早点休息。",
  ].join("\n");
};
const minutesOfDay = (localDateTime: string): number => clockToMinutes(clockOf(localDateTime));
const withinMinutesOfDay = (localDateTime: string, startBucket: number, endBucket: number): boolean => {
  const value = minutesOfDay(localDateTime);
  return value >= startBucket && value < endBucket;
};
const isReviewSession = (session: StudySession, sessions: StudySession[]): boolean =>
  sessions.some(
    (other) => other.id !== session.id && other.planNodeId === session.planNodeId && other.status === "completed" && other.scheduledFor < session.scheduledFor
  );

const missedStreakDays = (input: { localDate: string; sessions: StudySession[] }): number => {
  const byDate = new Map<string, StudySession[]>();
  for (const session of input.sessions) {
    const date = dateOf(session.scheduledFor);
    if (date < input.localDate) {
      byDate.set(date, [...(byDate.get(date) ?? []), session]);
    }
  }
  let streak = 0;
  for (const date of [...byDate.keys()].sort().reverse()) {
    const sessions = byDate.get(date) ?? [];
    if (!sessions.every((session) => session.status !== "completed" && session.status !== "in_progress")) {
      break;
    }
    streak += 1;
  }
  return streak;
};

const nudgeFor = (input: {
  kind: StudyNudgeKind;
  dedupeKey: string;
  text: string;
  buttons?: StudyNudge["buttons"];
  session?: StudySession | null;
  sessionIds?: string[];
}): StudyNudge => ({
  buttons: input.buttons ?? [],
  dedupeKey: input.dedupeKey,
  kind: input.kind,
  planNodeId: input.session?.planNodeId ?? null,
  scheduledFor: input.session?.scheduledFor ?? null,
  sessionId: input.session?.id ?? null,
  sessionIds: input.sessionIds ?? [],
  text: input.text,
});

export const buildStudyNudges = (input: StudyNudgeInput): StudyNudge[] => {
  const { config, events, leadMinutes, localDate, nodes, nowLocalDateTime, sessions, settings } = input;
  const nodeById = new Map(nodes.map((node) => [node.id, node] as const));
  const delivered = deliveredNudgeKeys(events);
  const today = sessions
    .filter((session) => dateOf(session.scheduledFor) === localDate)
    .sort((left, right) => left.scheduledFor.localeCompare(right.scheduledFor));
  const pending = today.filter((session) => session.status === "planned" || session.status === "in_progress");
  const candidate: StudyNudge[] = [];
  const windowStart = clockToMinutes(config.studyWindow.start);
  const windowEnd = clockToMinutes(config.studyWindow.end);
  const plannedIds: string[] = [];

  if (withinMinutesOfDay(nowLocalDateTime, windowStart - PRE_WINDOW_MINUTES, windowStart)) {
    const entries = pending.slice(0, MAX_UPCOMING_IN_NUDGE).map((session) => ({ node: nodeById.get(session.planNodeId), session }));
    const first = entries[0]?.session ?? null;
    const reviewEntries = entries.filter((entry) => isReviewSession(entry.session, sessions));
    const streak = missedStreakDays({ localDate, sessions });
    plannedIds.push(...entries.map((entry) => entry.session.id));
    if (first) {
      if (settings.streakRecovery && streak >= STREAK_BREAK_DAYS) {
        const key = `streak_recovery:${localDate}`;
        if (!delivered.has(key)) {
          candidate.push(
            nudgeFor({
              buttons: buttons(["start", "开始 20 分钟"], ["tomorrow", "改到明晚"]),
              dedupeKey: key,
              kind: "streak_recovery",
              session: first,
              sessionIds: plannedIds,
              text: renderStreakRecovery(entries, streak),
            })
          );
        }
      } else if (settings.reviewDue && reviewEntries.length > 0) {
        const review = reviewEntries[0];
        const key = `review_due:${localDate}`;
        if (review && !delivered.has(key)) {
          candidate.push(
            nudgeFor({
              buttons: buttons(["start", "开始复习"], ["snooze", "30 分钟后"], ["tomorrow", "改到明晚"]),
              dedupeKey: key,
              kind: "review_due",
              session: review.session,
              sessionIds: reviewEntries.map((entry) => entry.session.id),
              text: renderReviewDue(reviewEntries, reviewEntries.length),
            })
          );
        }
      } else if (settings.dailyPlan) {
        const key = `daily_plan:${localDate}`;
        if (!delivered.has(key)) {
          candidate.push(
            nudgeFor({
              buttons: dayPlanButtons(),
              dedupeKey: key,
              kind: "daily_plan",
              session: first,
              sessionIds: plannedIds,
              text: renderDailyPlan(
                config,
                entries,
                entries.reduce((sum, entry) => sum + entry.session.durationMinutes, 0)
              ),
            })
          );
        }
      }
    }
  }

  const planDelivered = delivered.has(`daily_plan:${localDate}`);
  if (settings.sessionDue) {
    for (const session of sessions) {
      if (session.status !== "planned") {
        continue;
      }
      const delta = minutesUntil(session.scheduledFor, nowLocalDateTime);
      const key = nudgeSessionKey(session.id, session.scheduledFor);
      if (
        delta <= leadMinutes &&
        delta >= -24 * 60 &&
        !delivered.has(key) &&
        !plannedIds.includes(session.id) &&
        !planDelivered &&
        !activeSnoozeUntil(events, session.id, nowLocalDateTime)
      ) {
        candidate.push(
          nudgeFor({
            buttons: sessionButtons(),
            dedupeKey: key,
            kind: "session_due",
            session,
            sessionIds: [session.id],
            text: renderSessionDue(nodeById.get(session.planNodeId), session),
          })
        );
      }
    }
  }

  if (settings.wrapUp && withinMinutesOfDay(nowLocalDateTime, windowEnd - WRAP_UP_MINUTES, windowEnd)) {
    const key = `wrap_up:${localDate}`;
    const completed = today.filter((session) => session.status === "completed");
    const first = pending[0] ?? null;
    if (!delivered.has(key) && completed.length > 0) {
      candidate.push(
        nudgeFor({
          buttons: first ? wrapUpButtons() : [],
          dedupeKey: key,
          kind: "wrap_up",
          session: first,
          sessionIds: pending.map((session) => session.id),
          text: renderWrapUp({
            doneMinutes: completed.reduce((sum, session) => sum + (session.actualMinutes ?? session.durationMinutes), 0),
            doneSessions: completed.length,
            plannedSessions: today.length,
            totalMinutes: pending.reduce((sum, session) => sum + session.durationMinutes, 0),
          }),
        })
      );
    }
  }
  const priority: Record<StudyNudgeKind, number> = {
    session_due: 0,
    wrap_up: 1,
    streak_recovery: 2,
    review_due: 3,
    daily_plan: 4,
  };
  return candidate.sort((left, right) => priority[left.kind] - priority[right.kind]);
};

export const previewStudyNudge = (input: { config: StudyGoalConfig; nodes: StudyPlanNode[]; sessions: StudySession[] }): StudyNudge => {
  const nodeById = new Map(input.nodes.map((node) => [node.id, node] as const));
  const upcoming = input.sessions
    .filter((session) => session.status === "planned")
    .sort((left, right) => left.scheduledFor.localeCompare(right.scheduledFor))
    .slice(0, MAX_UPCOMING_IN_NUDGE);
  const first = upcoming[0];
  if (!first) {
    return {
      buttons: [],
      dedupeKey: "preview",
      kind: "daily_plan",
      planNodeId: null,
      scheduledFor: null,
      sessionId: null,
      sessionIds: [],
      text: "还没有排课。生成计划后，Buni 会在学习时段前提醒你。",
    };
  }
  const entries = upcoming.map((session) => ({ node: nodeById.get(session.planNodeId), session }));
  return {
    buttons: dayPlanButtons(),
    dedupeKey: "preview",
    kind: "daily_plan",
    planNodeId: first.planNodeId,
    scheduledFor: first.scheduledFor,
    sessionId: first.id,
    sessionIds: upcoming.map((session) => session.id),
    text: renderDailyPlan(
      input.config,
      entries,
      upcoming.reduce((sum, session) => sum + session.durationMinutes, 0)
    ),
  };
};

export { clockOf, dateOf, formatClock, minutesSince };
