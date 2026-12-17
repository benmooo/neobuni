import { describe, expect, layer } from "@effect/vitest";
import type { Context } from "@neobuni/api/context";
import { taskRunsRouter } from "@neobuni/api/routers/task-runs";
import { attachTaskRunRuntimeTurn, createRuntimeSpan, createRuntimeTurn, createSchedule, createTaskRun, Database, updateTaskRun } from "@neobuni/db";
import { resetTables, seedTestProfile, testDatabaseLayer } from "@neobuni/db/testing/test-database";
import { call } from "@orpc/server";
import { Effect, Layer } from "effect";

import { captureOrpcError, createTestContext, withEffectRuntime } from "./test-support";

const testLayer = testDatabaseLayer("task-run-routes");

const reset = () => resetTables("runtime_spans", "runtime_turns", "task_runs", "schedules", "profiles", "`user`");

const prepare = () =>
  Effect.gen(function* () {
    yield* reset();
    yield* seedTestProfile({ profileId: "profile-route-1" });
  });

const withTestContext = <A, E>(profileId: string, body: (context: Context) => Effect.Effect<A, E>) =>
  Effect.gen(function* () {
    const database = yield* Database;
    return yield* withEffectRuntime(Layer.succeed(Database, database), (harness) => body(createTestContext(profileId, harness.runtime)));
  });

const seedSchedule = (profileId: string) =>
  createSchedule(profileId, {
    type: "monitor",
    title: "Weekly review",
    content: "Check the system",
    triggerAt: "2026-06-01T00:00:00.000Z",
    cronExpr: null,
    timezone: "Asia/Shanghai",
    metadata: {},
  });

describe("task-run routes", () => {
  layer(testLayer)("task-run routes", (it) => {
    it.effect("returns one task run", () =>
      Effect.gen(function* () {
        yield* prepare();
        const schedule = yield* seedSchedule("profile-route-1");
        const taskRun = yield* createTaskRun({
          profileId: "profile-route-1",
          scheduleId: schedule.id,
          scheduledFor: "2026-06-01T00:00:00.000Z",
          promptSnapshot: "Run review",
        });
        yield* updateTaskRun(taskRun.id, { status: "succeeded" });
        const data = yield* withTestContext("profile-route-1", (context) =>
          Effect.promise(() => call(taskRunsRouter.get, { taskRunId: taskRun.id }, { context }))
        );

        expect(data).toMatchObject({
          id: taskRun.id,
          scheduleId: schedule.id,
          status: "succeeded",
        });
      })
    );

    it.effect("returns task run plus runtime trace", () =>
      Effect.gen(function* () {
        yield* prepare();
        const schedule = yield* seedSchedule("profile-route-1");
        const taskRun = yield* createTaskRun({
          profileId: "profile-route-1",
          scheduleId: schedule.id,
          scheduledFor: "2026-06-01T00:00:00.000Z",
          promptSnapshot: "Run review",
        });
        const runtimeTurn = yield* createRuntimeTurn({
          profileId: "profile-route-1",
          providerKey: "openai",
          modelKey: "gpt-5",
          executionSource: "task_run",
          taskRunId: taskRun.id,
        });
        yield* attachTaskRunRuntimeTurn(taskRun.id, runtimeTurn.id);
        const span = yield* createRuntimeSpan({
          turnId: runtimeTurn.id,
          stage: "provider_stream",
          seq: 0,
          payload: { taskRunId: taskRun.id },
        });
        const data = yield* withTestContext("profile-route-1", (context) =>
          Effect.promise(() => call(taskRunsRouter.trace, { taskRunId: taskRun.id }, { context }))
        );

        expect(data).toMatchObject({
          taskRun: {
            id: taskRun.id,
            scheduleId: schedule.id,
            runtimeTurnId: runtimeTurn.id,
          },
          runtimeTurn: {
            id: runtimeTurn.id,
            taskRunId: taskRun.id,
          },
        });
        expect(data.spans).toHaveLength(1);
        expect(data.spans[0]).toMatchObject({
          id: span.id,
          turnId: runtimeTurn.id,
          stage: "provider_stream",
        });
      })
    );

    it.effect("returns 404 for another profile", () =>
      Effect.gen(function* () {
        yield* reset();
        yield* seedTestProfile({ profileId: "profile-route-1" });
        yield* seedTestProfile({
          email: "other@example.com",
          profileId: "profile-other",
          userId: "user-2",
        });
        const schedule = yield* seedSchedule("profile-other");
        const taskRun = yield* createTaskRun({
          profileId: "profile-other",
          scheduleId: schedule.id,
          scheduledFor: "2026-06-01T00:00:00.000Z",
          promptSnapshot: "Run review",
        });
        const error = yield* withTestContext("profile-route-1", (context) =>
          Effect.promise(() => captureOrpcError(() => call(taskRunsRouter.get, { taskRunId: taskRun.id }, { context })))
        );

        expect(error.code).toBe("NOT_FOUND");
      })
    );
  });
});
