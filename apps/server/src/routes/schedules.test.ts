import { afterEach, beforeEach, describe, expect, layer, vi } from "@effect/vitest";
import type { Context } from "@neobuni/api/context";
import { createSchedule, createTaskRun, Database, getSchedule, listSchedules, updateTaskRun } from "@neobuni/db";
import { resetTables, seedTestProfile, testDatabaseLayer } from "@neobuni/db/testing/test-database";
import { call } from "@orpc/server";
import { Effect, Layer } from "effect";

import { extrasRouter } from "../routers/extras";
import { captureOrpcError, createTestContext, withEffectRuntime } from "./test-support";

const testLayer = testDatabaseLayer("schedule-routes");

const reset = () => resetTables("runtime_spans", "runtime_turns", "task_runs", "events", "schedules", "profiles", "`user`");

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

const seedSchedule = (
  overrides: Partial<{
    content: string;
    cronExpr: string | null;
    metadata: Record<string, unknown>;
    timezone: string;
    title: string;
    triggerAt: string | null;
    type: "reminder" | "alarm" | "monitor";
  }> = {}
) =>
  createSchedule("profile-route-1", {
    type: "monitor",
    title: "Weekly review",
    content: "Check the system",
    triggerAt: "2026-06-01T00:00:00.000Z",
    cronExpr: "0 8 * * MON",
    timezone: "Asia/Shanghai",
    metadata: { localDisplay: "2026-06-01 08:00 Asia/Shanghai" },
    ...overrides,
  });

describe("schedule routes", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-30T00:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  layer(testLayer)("schedule routes", (it) => {
    it.effect("plans the next trigger for cron-backed schedules", () =>
      Effect.gen(function* () {
        yield* prepare();
        const schedule = yield* withTestContext("profile-route-1", (context) =>
          Effect.promise(() =>
            call(
              extrasRouter.schedules.create,
              {
                type: "monitor",
                title: "Weekly review",
                content: "Check the system",
                triggerAt: null,
                cronExpr: "0 8 * * MON",
                timezone: "Asia/Shanghai",
                metadata: {},
              },
              { context }
            )
          )
        );

        expect(schedule).toMatchObject({
          profileId: "profile-route-1",
          type: "monitor",
          title: "Weekly review",
          triggerAt: "2026-06-01T00:00:00.000Z",
          cronExpr: "0 8 * * MON",
          timezone: "Asia/Shanghai",
          metadata: {
            localDisplay: "2026-06-01 08:00 Asia/Shanghai",
          },
        });
        expect(yield* getSchedule(schedule.id)).toMatchObject({
          id: schedule.id,
          triggerAt: "2026-06-01T00:00:00.000Z",
        });
      })
    );

    it.effect("returns schedules with latest task run summary", () =>
      Effect.gen(function* () {
        yield* prepare();
        const first = yield* seedSchedule({
          title: "Weekly review",
          triggerAt: "2026-06-01T00:00:00.000Z",
        });
        const second = yield* seedSchedule({
          title: "Morning briefing",
          triggerAt: "2026-06-02T00:00:00.000Z",
        });
        const taskRun = yield* createTaskRun({
          profileId: "profile-route-1",
          scheduleId: first.id,
          scheduledFor: "2026-06-01T00:00:00.000Z",
          promptSnapshot: "Run the weekly review",
        });
        yield* updateTaskRun(taskRun.id, {
          status: "failed",
          attempt: 1,
          errorJson: JSON.stringify({ message: "provider timeout" }),
        });

        const data = yield* withTestContext("profile-route-1", (context) => Effect.promise(() => call(extrasRouter.schedules.list, undefined, { context })));

        expect(data).toHaveLength(2);
        const firstView = data.find((item) => item.id === first.id);
        const secondView = data.find((item) => item.id === second.id);
        expect(firstView).toMatchObject({
          id: first.id,
          title: "Weekly review",
          latestTaskRun: {
            id: taskRun.id,
            status: "failed",
            error: {
              message: "provider timeout",
            },
          },
        });
        expect(secondView).toMatchObject({
          id: second.id,
          title: "Morning briefing",
          latestTaskRun: null,
        });
      })
    );

    it.effect("returns one schedule", () =>
      Effect.gen(function* () {
        yield* prepare();
        const schedule = yield* seedSchedule({ title: "Ops audit" });
        const data = yield* withTestContext("profile-route-1", (context) =>
          Effect.promise(() => call(extrasRouter.schedules.get, { scheduleId: schedule.id }, { context }))
        );

        expect(data).toMatchObject({
          id: schedule.id,
          title: "Ops audit",
        });
      })
    );

    it.effect("returns run history", () =>
      Effect.gen(function* () {
        yield* prepare();
        const schedule = yield* seedSchedule();
        const taskRun = yield* createTaskRun({
          profileId: "profile-route-1",
          scheduleId: schedule.id,
          scheduledFor: "2026-06-01T00:00:00.000Z",
          promptSnapshot: "Run the weekly review",
        });
        yield* updateTaskRun(taskRun.id, { status: "succeeded" });
        const data = yield* withTestContext("profile-route-1", (context) =>
          Effect.promise(() => call(extrasRouter.schedules.listTaskRuns, { scheduleId: schedule.id, limit: 5 }, { context }))
        );

        expect(data).toHaveLength(1);
        expect(data[0]).toMatchObject({
          id: taskRun.id,
          scheduleId: schedule.id,
          status: "succeeded",
        });
      })
    );

    it.effect("rejects malformed cron expressions", () =>
      Effect.gen(function* () {
        yield* prepare();
        const error = yield* withTestContext("profile-route-1", (context) =>
          Effect.promise(() =>
            captureOrpcError(() =>
              call(
                extrasRouter.schedules.create,
                {
                  type: "monitor",
                  title: "Broken schedule",
                  content: "This should fail",
                  triggerAt: null,
                  cronExpr: "not-a-cron",
                  timezone: "Asia/Shanghai",
                  metadata: {},
                },
                { context }
              )
            )
          )
        );

        expect(error.code).toBe("BAD_REQUEST");
        expect(error.message).toContain("cronExpr");
        expect(yield* listSchedules("profile-route-1")).toEqual([]);
      })
    );

    it.effect("rejects an explicit triggerAt that does not match cronExpr", () =>
      Effect.gen(function* () {
        yield* prepare();
        const schedule = yield* seedSchedule();
        const error = yield* withTestContext("profile-route-1", (context) =>
          Effect.promise(() =>
            captureOrpcError(() =>
              call(
                extrasRouter.schedules.update,
                {
                  scheduleId: schedule.id,
                  triggerAt: "2026-05-30T00:00:00.000Z",
                },
                { context }
              )
            )
          )
        );

        expect(error.code).toBe("BAD_REQUEST");
        expect(error.message).toContain("triggerAt");
        expect((yield* getSchedule(schedule.id))?.triggerAt).toBe("2026-06-01T00:00:00.000Z");
      })
    );
  });
});
