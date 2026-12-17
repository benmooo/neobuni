import { describe, expect, it } from "@effect/vitest";
import { createSchedule, createTaskRun, getTaskRun, listEvents } from "@neobuni/db";
import { seedTestProfile, testDatabaseLayer } from "@neobuni/db/testing/test-database";
import { Deferred, Effect, Fiber, Layer } from "effect";
import { TestClock } from "effect/testing";
import { AppConfig, buildAppConfig, type TaskRunWorkerConfig } from "../config";
import { runWorkerTick } from "../effect/worker-loop";
import { ENV } from "../env.server";
import { HeadlessTaskTurnRunner, type HeadlessTaskTurnRunnerShape, TaskRunWorker } from "./worker";

const baseWorkers = buildAppConfig(ENV, {}).workers;
const configLayer = (overrides: Partial<TaskRunWorkerConfig> = {}) =>
  AppConfig.layerTest({
    workers: { ...baseWorkers, taskRun: { ...baseWorkers.taskRun, ...overrides } },
  });
const makeLayer = (run: HeadlessTaskTurnRunnerShape["run"], overrides?: Partial<TaskRunWorkerConfig>) =>
  TaskRunWorker.layer.pipe(
    Layer.provide(configLayer(overrides)),
    Layer.provide(Layer.succeed(HeadlessTaskTurnRunner, HeadlessTaskTurnRunner.of({ run }))),
    Layer.provideMerge(testDatabaseLayer("task-runs-worker"))
  );
const result = {
  runtimeTurnId: "turn-1",
  assistantText: "done",
  providerOutcome: "completed",
  transcript: null,
};
const seedTaskRun = (input?: { inputSnapshot?: Record<string, unknown> | null; maxAttempts?: number; toolPolicySnapshot?: Record<string, unknown> }) =>
  Effect.gen(function* () {
    yield* seedTestProfile({ email: "task-run@example.com" });
    const schedule = yield* createSchedule("profile-1", {
      type: "monitor",
      title: "Scheduled task",
      content: "Fetch data and send it.",
      triggerAt: "2026-06-01T08:00:00.000Z",
      cronExpr: "0 8 * * *",
      timezone: "UTC",
      metadata: {},
    });
    return yield* createTaskRun({
      profileId: "profile-1",
      scheduleId: schedule.id,
      scheduledFor: "2026-06-01T08:00:00.000Z",
      promptSnapshot: "Fetch data and send it.",
      toolPolicySnapshot: input?.toolPolicySnapshot ?? {
        toolAllowlist: ["send_chat_message"],
        timeoutMs: 120_000,
      },
      inputSnapshot: input?.inputSnapshot ?? { deliveryIntent: { conversationId: "conversation-1" } },
      maxAttempts: input?.maxAttempts,
    });
  });
const nowIso = "2026-06-01T09:00:00.000Z";
const eventTypes = () => Effect.map(listEvents("profile-1"), (events) => events.map((event) => event.type).sort());

describe("TaskRunWorker", () => {
  it.effect("claims, runs, and completes a task run", () => {
    const calls: string[] = [];
    const layer = makeLayer((input) =>
      Effect.gen(function* () {
        calls.push("run");
        if (input.onTurnCreated) {
          yield* input.onTurnCreated("turn-1");
        }
        calls.push("attached");
        return result;
      })
    );
    return Effect.gen(function* () {
      const taskRun = yield* seedTaskRun();
      const worker = yield* TaskRunWorker;
      expect(yield* worker.executeClaimed({ nowIso, workerId: "worker-1", taskRun })).toEqual({
        claimed: true,
        succeeded: true,
        failed: false,
      });
      expect(calls).toEqual(["run", "attached"]);
      expect(yield* getTaskRun(taskRun.id)).toMatchObject({
        status: "succeeded",
        attempt: 1,
        runtimeTurnId: "turn-1",
        result: { assistantText: "done", providerOutcome: "completed", transcript: null },
      });
      expect(yield* eventTypes()).toEqual(["task_run.started", "task_run.succeeded"]);
    }).pipe(Effect.provide(layer));
  });

  it.effect("schedules retry when the headless run fails", () =>
    Effect.gen(function* () {
      const taskRun = yield* seedTaskRun();
      const worker = yield* TaskRunWorker;
      expect(yield* worker.executeClaimed({ nowIso, workerId: "worker-1", taskRun })).toEqual({
        claimed: true,
        succeeded: false,
        failed: true,
      });
      const failed = yield* getTaskRun(taskRun.id);
      expect(failed).toMatchObject({
        status: "retry_scheduled",
        attempt: 1,
        error: { message: "provider failed" },
      });
      expect(Date.parse(failed?.nextRetryAt ?? "") - Date.parse(failed?.updatedAt ?? "")).toBe(60_000);
      expect(yield* eventTypes()).toEqual(["task_run.failed", "task_run.started"]);
    }).pipe(Effect.provide(makeLayer(() => Effect.fail(new Error("provider failed")))))
  );

  it.effect("runs channel delivery schedules with a public-safe surface policy", () => {
    let capturedSurface: string | null = null;
    const layer = makeLayer((input) =>
      Effect.sync(() => {
        capturedSurface = input.surfacePolicy?.surface ?? null;
        return result;
      })
    );
    return Effect.gen(function* () {
      const taskRun = yield* seedTaskRun({
        inputSnapshot: {
          deliveryIntent: {
            conversationId: null,
            channelTarget: { platform: "telegram", targetId: "-1001234567890" },
          },
        },
      });
      const worker = yield* TaskRunWorker;
      expect(yield* worker.executeClaimed({ nowIso, workerId: "worker-1", taskRun })).toEqual({
        claimed: true,
        succeeded: true,
        failed: false,
      });
      expect(capturedSurface ?? "").toBe("task_run_public_safe");
    }).pipe(Effect.provide(layer));
  });

  it.effect("fails the task run when the turn exceeds its timeout", () =>
    Effect.gen(function* () {
      const started = yield* Deferred.make<void>();
      const layer = makeLayer(
        () =>
          Effect.gen(function* () {
            yield* Deferred.succeed(started, undefined);
            yield* Effect.never;
            return result;
          }),
        { timeoutMs: 1000 }
      );
      return yield* Effect.gen(function* () {
        const taskRun = yield* seedTaskRun({ toolPolicySnapshot: { timeoutMs: 1000 } });
        const worker = yield* TaskRunWorker;
        const fiber = yield* Effect.forkChild(worker.executeClaimed({ nowIso, workerId: "worker-1", taskRun }));
        yield* Deferred.await(started);
        yield* TestClock.adjust("1000 millis");
        expect(yield* Fiber.join(fiber)).toEqual({ claimed: true, succeeded: false, failed: true });
        expect(yield* getTaskRun(taskRun.id)).toMatchObject({
          status: "retry_scheduled",
          error: { message: "Headless task turn timed out after 1000ms" },
        });
      }).pipe(Effect.provide(layer));
    })
  );

  it.effect("attaches the runtime turn before failing", () =>
    Effect.gen(function* () {
      const taskRun = yield* seedTaskRun();
      const worker = yield* TaskRunWorker;
      expect(yield* worker.executeClaimed({ nowIso, workerId: "worker-1", taskRun })).toEqual({
        claimed: true,
        succeeded: false,
        failed: true,
      });
      expect(yield* getTaskRun(taskRun.id)).toMatchObject({
        status: "retry_scheduled",
        runtimeTurnId: "turn-attached",
      });
    }).pipe(
      Effect.provide(
        makeLayer((input) =>
          Effect.gen(function* () {
            if (input.onTurnCreated) {
              yield* input.onTurnCreated("turn-attached");
            }
            return yield* Effect.fail(new Error("failed after attach"));
          })
        )
      )
    )
  );

  it.effect("retries failed worker ticks with backoff", () =>
    Effect.gen(function* () {
      let attempts = 0;
      const fiber = yield* Effect.forkChild(
        runWorkerTick(
          "test-worker",
          Effect.gen(function* () {
            attempts += 1;
            return yield* Effect.fail(new Error("tick failed"));
          })
        )
      );
      yield* TestClock.adjust("1 minute");
      yield* Fiber.join(fiber);
      expect(attempts).toBe(4);
    })
  );
});
