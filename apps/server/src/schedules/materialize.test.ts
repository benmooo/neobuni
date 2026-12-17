import { describe, expect, it } from "@effect/vitest";
import {
  createSchedule,
  createTaskRun,
  type Database,
  getSchedule,
  getTaskRunByScheduleAndScheduledFor,
  listEvents,
  listTaskRunsBySchedule,
} from "@neobuni/db";
import { seedTestProfile, testDatabaseLayer } from "@neobuni/db/testing/test-database";
import { Effect, Fiber, Layer } from "effect";
import { TestClock } from "effect/testing";
import { AppConfig, buildAppConfig } from "../config";
import { ENV } from "../env.server";
import { buildFallbackPrompt, materializeDueSchedule } from "./materialize";
import { ScheduleMaterializer } from "./materializer";

const baseWorkers = buildAppConfig(ENV, {}).workers;
const withDb = <A, E>(effect: Effect.Effect<A, E, Database>, name: string) => Effect.provide(effect, testDatabaseLayer(`schedule-materialize-${name}`));
const seed = (email: string) => seedTestProfile({ email });
const scheduleInput = (overrides: Record<string, unknown> = {}) => ({
  type: "reminder" as const,
  title: "Morning task",
  content: "Do the task",
  triggerAt: "2026-06-01T08:00:00.000Z",
  cronExpr: "0 8 * * *",
  timezone: "UTC",
  metadata: {},
  ...overrides,
});
const workerLayer = (tickMs = 1000) =>
  ScheduleMaterializer.layer.pipe(
    Layer.provide(
      AppConfig.layerTest({
        workers: { ...baseWorkers, scheduleMaterializer: { ...baseWorkers.scheduleMaterializer, tickMs } },
      })
    ),
    Layer.provideMerge(testDatabaseLayer("schedule-materializer"))
  );

describe("materializeDueSchedule", () => {
  it.effect("creates a task_run from the schedule blueprint and advances recurring triggerAt", () =>
    withDb(
      Effect.gen(function* () {
        yield* seed("materialize-blueprint@example.com");
        const schedule = yield* createSchedule(
          "profile-1",
          scheduleInput({
            type: "monitor",
            blueprint: {
              version: 1,
              prompt: "Fetch the latest headlines and send a summary.",
              toolAllowlist: ["get_news_headlines", "send_channel_message"],
              maxSteps: 4,
              timeoutMs: 120_000,
              deliveryIntent: { conversationId: null, channelTarget: { platform: "telegram", targetAlias: "team-news", targetId: null } },
              input: { provider: "newsnow" },
            },
          })
        );
        const result = yield* materializeDueSchedule({ nowIso: "2026-06-01T09:00:00.000Z", schedule });
        expect(result).toEqual({
          scheduleId: schedule.id,
          taskRunId: expect.any(String),
          scheduledFor: "2026-06-01T08:00:00.000Z",
          materialized: true,
          nextTriggerAt: "2026-06-02T08:00:00.000Z",
          completed: false,
        });
        const taskRun = yield* getTaskRunByScheduleAndScheduledFor({ scheduleId: schedule.id, scheduledFor: "2026-06-01T08:00:00.000Z" });
        expect(taskRun).toMatchObject({
          profileId: "profile-1",
          inputSnapshot: { deliveryIntent: { channelTarget: { platform: "telegram", targetAlias: "team-news", targetId: null } } },
          toolPolicySnapshot: { toolAllowlist: ["get_news_headlines", "send_channel_message"], maxSteps: 4, timeoutMs: 120_000 },
        });
        expect(taskRun?.promptSnapshot).toContain("This scheduled task is due now.");
        expect(taskRun?.promptSnapshot).toContain("Fetch the latest headlines and send a summary.");
        expect(taskRun?.promptSnapshot).toContain("Do not create, update, delete, or request another schedule");
        expect(yield* getSchedule(schedule.id)).toMatchObject({
          triggerAt: "2026-06-02T08:00:00.000Z",
          status: "active",
          lastMaterializedAt: "2026-06-01T09:00:00.000Z",
        });
        expect((yield* listEvents("profile-1")).find((item) => item.type === "schedule.materialized")?.payload).toMatchObject({
          scheduleId: schedule.id,
          taskRunId: result.taskRunId,
          completed: false,
        });
      }),
      "blueprint"
    )
  );

  it.effect("falls back to reminder prompt and completes one-shot schedules", () =>
    withDb(
      Effect.gen(function* () {
        yield* seed("materialize-oneshot@example.com");
        const schedule = yield* createSchedule(
          "profile-1",
          scheduleInput({
            title: "One-shot reminder",
            content: "Send the user a reminder.",
            triggerAt: "2026-06-01T10:00:00.000Z",
            cronExpr: null,
          })
        );
        const fallbackPrompt = buildFallbackPrompt(schedule);
        const result = yield* materializeDueSchedule({ nowIso: "2026-06-01T10:05:00.000Z", schedule });
        expect(result).toMatchObject({
          scheduleId: schedule.id,
          scheduledFor: "2026-06-01T10:00:00.000Z",
          materialized: true,
          nextTriggerAt: null,
          completed: true,
        });
        expect(
          (yield* getTaskRunByScheduleAndScheduledFor({
            scheduleId: schedule.id,
            scheduledFor: "2026-06-01T10:00:00.000Z",
          }))?.promptSnapshot
        ).toBe(fallbackPrompt);
        expect(yield* getSchedule(schedule.id)).toMatchObject({
          triggerAt: null,
          status: "completed",
          lastMaterializedAt: "2026-06-01T10:05:00.000Z",
        });
      }),
      "oneshot"
    )
  );

  it.effect("hardens the default materialized tool policy without an allowlist", () =>
    withDb(
      Effect.gen(function* () {
        yield* seed("materialize-policy@example.com");
        const schedule = yield* createSchedule(
          "profile-1",
          scheduleInput({
            type: "alarm",
            title: "Send a Feishu message",
            content: "test message",
            triggerAt: "2026-06-13T08:01:55.636Z",
            cronExpr: null,
            timezone: "Asia/Shanghai",
            metadata: { source: "chat_tool", conversationId: "conversation-1" },
            blueprint: {
              version: 1,
              prompt: "等待到触发时间后，向 Telegram 目标别名 hermes0 发送文本消息：test message。",
              toolAllowlist: null,
              maxSteps: null,
              timeoutMs: null,
              deliveryIntent: { conversationId: null, channelTarget: { platform: "telegram", targetAlias: "hermes0", targetId: null } },
              input: null,
            },
          })
        );
        yield* materializeDueSchedule({ nowIso: "2026-06-13T08:02:00.000Z", schedule });
        const taskRun = yield* getTaskRunByScheduleAndScheduledFor({
          scheduleId: schedule.id,
          scheduledFor: "2026-06-13T08:01:55.636Z",
        });
        expect(taskRun?.promptSnapshot).toContain("This scheduled task is due now.");
        expect(taskRun?.promptSnapshot).toContain("Execute the task now instead of scheduling it again.");
        expect(taskRun?.promptSnapshot).toContain("等待到触发时间后，向 Telegram 目标别名 hermes0 发送文本消息：test message。");
        const allowlist = (taskRun?.toolPolicySnapshot as { toolAllowlist?: string[] } | null)?.toolAllowlist;
        expect(allowlist).toContain("send_channel_message");
        expect(allowlist).not.toContain("create_schedule");
        expect(allowlist).not.toContain("create_reminder");
        expect(allowlist).not.toContain("update_schedule");
        expect(allowlist).not.toContain("delete_schedule");
      }),
      "policy"
    )
  );

  it.effect("treats duplicate task_run creation as an already-materialized slot", () =>
    withDb(
      Effect.gen(function* () {
        yield* seed("materialize-dup@example.com");
        const schedule = yield* createSchedule("profile-1", scheduleInput());
        const existing = yield* createTaskRun({
          profileId: "profile-1",
          scheduleId: schedule.id,
          scheduledFor: "2026-06-01T08:00:00.000Z",
          promptSnapshot: "existing",
        });
        const result = yield* materializeDueSchedule({ nowIso: "2026-06-01T09:00:00.000Z", schedule });
        expect(result).toMatchObject({ scheduleId: schedule.id, taskRunId: existing.id, materialized: true });
        expect(yield* listTaskRunsBySchedule(schedule.id)).toHaveLength(1);
      }),
      "duplicate"
    )
  );
});

describe("ScheduleMaterializer", () => {
  const config = { enabled: true, limitPerProfile: 20, tickMs: 1000 };
  it.effect("materializes due schedules and reports sweep counts", () =>
    Effect.gen(function* () {
      yield* seed("materializer@example.com");
      const recurring = yield* createSchedule("profile-1", scheduleInput());
      const oneShot = yield* createSchedule("profile-1", scheduleInput({ title: "One shot", content: "Do once", cronExpr: null }));
      const worker = yield* ScheduleMaterializer;
      const result = yield* worker.runSweep({ config, nowIso: "2026-06-01T09:00:00.000Z" });
      expect(result.profileResults).toEqual([{ profileId: "profile-1", dueCount: 2, materializedCount: 2, completedCount: 1, failureCount: 0 }]);
      expect(yield* getSchedule(recurring.id)).toMatchObject({ status: "active", triggerAt: "2026-06-02T08:00:00.000Z" });
      expect(yield* getSchedule(oneShot.id)).toMatchObject({ status: "completed", triggerAt: null });
      expect((yield* listEvents("profile-1")).filter((event) => event.type === "schedule.materialized")).toHaveLength(2);
    }).pipe(Effect.provide(workerLayer()))
  );

  it.effect("ticks on the configured interval with the test clock", () =>
    Effect.gen(function* () {
      yield* seed("materializer-tick@example.com");
      yield* createSchedule("profile-1", scheduleInput({ cronExpr: null }));
      yield* TestClock.setTime(Date.parse("2026-06-01T09:00:00.000Z"));
      const worker = yield* ScheduleMaterializer;
      const fiber = yield* Effect.forkChild(worker.runLoop);
      yield* TestClock.adjust("5000 millis");
      yield* Fiber.interrupt(fiber);
      expect((yield* listEvents("profile-1")).filter((event) => event.type === "schedule.materialized")).toHaveLength(1);
    }).pipe(Effect.provide(workerLayer(1000)))
  );
});
