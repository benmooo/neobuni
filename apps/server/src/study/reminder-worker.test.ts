import { describe, expect, it } from "@effect/vitest";
import type { StudyGoalConfig, StudyPlanNode, StudySession } from "@neobuni/contracts";
import { createGoal, createStudyPlan, createStudySessions, Database, listEvents, upsertStudyGoalConfig } from "@neobuni/db";
import { seedTestProfile, testDatabaseLayer } from "@neobuni/db/testing/test-database";
import { Effect, Layer } from "effect";
import { AppConfig, buildAppConfig } from "../config";
import { ENV } from "../env.server";
import { DiscordService } from "../integrations/discord";
import { FeishuService } from "../integrations/feishu";
import { QqService } from "../integrations/qq";
import { TelegramService } from "../integrations/telegram";
import { StudyReminderWorker } from "./reminder-worker";

const baseWorkers = buildAppConfig(ENV, {}).workers;
const config: StudyGoalConfig = {
  targetAt: "2027-05-23T00:00:00.000Z",
  dailyMinutes: 90,
  studyWindow: { start: "20:00", end: "22:30" },
  restDays: [0],
  timezone: "Asia/Shanghai",
  quietHours: null,
  channels: [{ platform: "telegram", targetAlias: "me", targetId: null }],
  syllabusTemplateId: "system-architect-2026",
  planStyle: { maxLessonMinutes: 45, minLessonMinutes: 20, reviewRatio: 0.35 },
};
const node: StudyPlanNode = {
  id: "lesson-1",
  planId: "plan-1",
  parentId: "topic-1",
  kind: "lesson",
  order: 1,
  title: "Quality attributes",
  objective: "Explain quality attributes",
  whatText: "Quality attributes and trade-offs",
  howText: "Draw a scenario and explain two tactics",
  resources: [],
  estimatedMinutes: 40,
  weight: 1,
  paper: "case",
  syllabusRefs: ["topic.quality"],
  prerequisites: [],
  checkSpecs: [],
};
const session: StudySession = {
  id: "session-1",
  profileId: "profile-1",
  goalId: "goal-1",
  planNodeId: "lesson-1",
  scheduledFor: "2026-10-26T20:30",
  timezone: "Asia/Shanghai",
  durationMinutes: 40,
  status: "planned",
  startedAt: null,
  completedAt: null,
  actualMinutes: null,
  rescheduledFrom: null,
  notes: null,
  createdAt: "2026-10-25T00:00:00.000Z",
  updatedAt: "2026-10-25T00:00:00.000Z",
};
const reminderConfig = { enabled: true, leadMinutes: 60, maxPerDay: 2, tickMs: 60_000 };
const now = new Date("2026-10-26T12:00:00.000Z");
interface Call {
  input: unknown;
  profileId: string;
}
const record = (calls: Call[]) => (profileId: string, input: unknown) =>
  Effect.sync(() => {
    calls.push({ profileId, input });
    return { delivered: true, messageId: "1" };
  });
const noop = {
  getEffectiveConfig: () => Effect.die(new Error("unused")),
  getTenantAccessToken: () => Effect.die(new Error("unused")),
  listTargets: () => Effect.succeed([]),
  saveConfig: () => Effect.die(new Error("unused")),
  verifyInteractionSignature: () => false,
};
const makeLayer = (calls: Call[], overrides: Partial<typeof reminderConfig> = {}) =>
  StudyReminderWorker.layer.pipe(
    Layer.provide(
      AppConfig.layerTest({
        workers: { ...baseWorkers, studyReminder: { ...baseWorkers.studyReminder, ...overrides } },
      })
    ),
    Layer.provide(Layer.succeed(TelegramService, TelegramService.of({ ...noop, sendMessage: record(calls) } as never))),
    Layer.provide(Layer.succeed(DiscordService, DiscordService.of({ ...noop, sendMessage: record([]) } as never))),
    Layer.provide(Layer.succeed(FeishuService, FeishuService.of({ ...noop, sendMessage: record([]) } as never))),
    Layer.provide(Layer.succeed(QqService, QqService.of({ ...noop, sendMessage: record([]) } as never))),
    Layer.provideMerge(testDatabaseLayer("study-reminder-worker"))
  );
const seedEvent = (input: { createdAt: string; payload: Record<string, unknown>; type: string }) =>
  Effect.gen(function* () {
    const { client } = yield* Database;
    yield* Effect.promise(() =>
      client.execute({
        sql: "INSERT INTO events (id, profile_id, type, payload_json, created_at) VALUES (?, ?, ?, ?, ?)",
        args: [crypto.randomUUID(), "profile-1", input.type, JSON.stringify(input.payload), input.createdAt],
      })
    );
  });
const seedStudy = (input?: {
  events?: Array<{ createdAt: string; payload: Record<string, unknown>; type: string }>;
  goalConfig?: StudyGoalConfig;
  sessions?: StudySession[];
}) =>
  Effect.gen(function* () {
    yield* seedTestProfile({ email: "study-reminder@example.com" });
    const goal = yield* createGoal({
      id: "goal-1",
      profileId: "profile-1",
      title: "Pass the exam",
      desiredOutcome: "Pass",
      status: "active",
      horizon: "project",
      successCriteria: [],
      constraints: [],
      autonomyMode: "collaborate",
      planVersion: 0,
      nextReviewAt: null,
    });
    yield* upsertStudyGoalConfig({ goalId: goal.id, profileId: "profile-1", config: input?.goalConfig ?? config });
    yield* createStudyPlan({
      plan: {
        id: "plan-1",
        profileId: "profile-1",
        goalId: goal.id,
        version: 1,
        status: "active",
        templateId: "system-architect-2026",
        diagnostics: [],
        activatedAt: "2026-10-25T00:00:00.000Z",
      },
      nodes: [node],
    });
    yield* createStudySessions((input?.sessions ?? [session]).map((item) => ({ ...item, profileId: "profile-1", goalId: goal.id })));
    for (const event of input?.events ?? []) {
      yield* seedEvent(event);
    }
  });
const sweep = (seedInput?: Parameters<typeof seedStudy>[0], calls: Call[] = []) =>
  Effect.gen(function* () {
    yield* seedStudy(seedInput);
    const worker = yield* StudyReminderWorker;
    const result = yield* worker.runSweep({ config: reminderConfig, now });
    return { events: yield* listEvents("profile-1"), result };
  }).pipe(Effect.provide(makeLayer(calls)));

describe("StudyReminderWorker", () => {
  it.effect("sends a reminder for a session inside the lead window", () =>
    Effect.gen(function* () {
      const calls: Call[] = [];
      const { events, result } = yield* sweep(undefined, calls);
      expect(result).toMatchObject({ delivered: 1, reminderCount: 1 });
      expect(calls).toHaveLength(1);
      expect(calls[0]?.profileId).toBe("profile-1");
      expect(calls[0]?.input).toMatchObject({ message: { type: "text" }, targetAlias: "me" });
      expect(events.find((event) => event.type === "study.reminder_sent")?.payload).toMatchObject({
        sessionId: "session-1",
      });
    })
  );

  it.effect("does not send during quiet hours", () =>
    Effect.gen(function* () {
      const calls: Call[] = [];
      yield* sweep({ goalConfig: { ...config, quietHours: { start: "19:00", end: "21:00" } } }, calls);
      expect(calls).toHaveLength(0);
    })
  );

  it.effect("does not resend a reminder for the same session", () =>
    Effect.gen(function* () {
      const calls: Call[] = [];
      yield* sweep(
        {
          events: [
            {
              createdAt: "2026-10-26T12:00:00.000Z",
              payload: { scheduledFor: "2026-10-26T20:30", sessionId: "session-1" },
              type: "study.reminder_sent",
            },
          ],
        },
        calls
      );
      expect(calls).toHaveLength(0);
    })
  );

  it.effect("respects the daily reminder cap", () =>
    Effect.gen(function* () {
      const calls: Call[] = [];
      yield* sweep(
        {
          events: [
            { createdAt: "2026-10-26T01:00:00.000Z", payload: { sessionId: "old-1" }, type: "study.reminder_sent" },
            { createdAt: "2026-10-26T02:00:00.000Z", payload: { sessionId: "old-2" }, type: "study.reminder_sent" },
          ],
        },
        calls
      );
      expect(calls).toHaveLength(0);
    })
  );

  it.effect("still reminds for a session missed earlier today", () =>
    Effect.gen(function* () {
      const calls: Call[] = [];
      yield* sweep({ sessions: [{ ...session, scheduledFor: "2026-10-26T18:00" }] }, calls);
      expect(calls).toHaveLength(1);
    })
  );

  it.effect("does nothing when there are no channels", () =>
    Effect.gen(function* () {
      const calls: Call[] = [];
      const { result } = yield* sweep({ goalConfig: { ...config, channels: [] } }, calls);
      expect(calls).toHaveLength(0);
      expect(result.reminderCount).toBe(0);
    })
  );
});
