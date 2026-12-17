import { Database, type DbFailure, listActiveProfiles, listDueSchedules } from "@neobuni/db";
import { Clock, Context, Effect, Layer } from "effect";

import { AppConfig, type ScheduleMaterializerConfig } from "../config";
import { runWorkerLoop } from "../effect/worker-loop";
import { materializeDueSchedule } from "./materialize";

interface ScheduleMaterializerProfileResult {
  completedCount: number;
  dueCount: number;
  failureCount: number;
  materializedCount: number;
  profileId: string;
}
interface ScheduleMaterializerSweepResult {
  profileResults: ScheduleMaterializerProfileResult[];
  startedAt: string;
}
interface ScheduleMaterializerSweepInput {
  config?: ScheduleMaterializerConfig;
  nowIso?: string;
  profileIds?: readonly string[];
}
interface ScheduleMaterializerShape {
  readonly runLoop: Effect.Effect<void>;
  readonly runSweep: (input?: ScheduleMaterializerSweepInput) => Effect.Effect<ScheduleMaterializerSweepResult, DbFailure>;
}

const logSweepResult = (result: ScheduleMaterializerSweepResult) => {
  const total = (key: keyof Omit<ScheduleMaterializerProfileResult, "profileId">) => result.profileResults.reduce((sum, profile) => sum + profile[key], 0);
  const due = total("dueCount");
  const materialized = total("materializedCount");
  const failures = total("failureCount");
  return due === 0 && materialized === 0 && failures === 0
    ? Effect.void
    : Effect.logInfo(
        `[buni/schedule-materializer] sweep: profiles=${result.profileResults.length} due=${due} materialized=${materialized} failures=${failures}`
      );
};

export class ScheduleMaterializer extends Context.Service<ScheduleMaterializer, ScheduleMaterializerShape>()("@neobuni/server/ScheduleMaterializer") {
  static readonly layer: Layer.Layer<ScheduleMaterializer, never, AppConfig | Database> = Layer.effect(
    ScheduleMaterializer,
    Effect.gen(function* () {
      const database = yield* Database;
      const config = (yield* AppConfig).workers.scheduleMaterializer;

      const runSweep = Effect.fn("ScheduleMaterializer.runSweep")(function* (input?: ScheduleMaterializerSweepInput) {
        const effectiveConfig = input?.config ?? config;
        const startedAt = input?.nowIso ?? new Date(yield* Clock.currentTimeMillis).toISOString();
        const profiles = (yield* listActiveProfiles()).filter((profile) => input?.profileIds === undefined || input.profileIds.includes(profile.id));
        const profileResults = yield* Effect.forEach(
          profiles,
          (profile) =>
            Effect.gen(function* () {
              const dueSchedules = yield* listDueSchedules(profile.id, {
                nowIso: startedAt,
                limit: effectiveConfig.limitPerProfile,
              });
              const results = yield* Effect.forEach(
                dueSchedules,
                (schedule) => {
                  const onFailure = (error: unknown) =>
                    Effect.logWarning(`[buni/schedule-materializer] schedule=${schedule.id} materialization failed`, error).pipe(Effect.as(null));
                  return materializeDueSchedule({ nowIso: startedAt, schedule }).pipe(
                    Effect.catchTags({
                      ConflictError: onFailure,
                      DbError: onFailure,
                    }),
                    Effect.catchDefect((defect) =>
                      Effect.logWarning(`[buni/schedule-materializer] schedule=${schedule.id} materialization crashed`, defect).pipe(Effect.as(null))
                    )
                  );
                },
                { concurrency: 8 }
              );
              return {
                profileId: profile.id,
                dueCount: dueSchedules.length,
                materializedCount: results.filter((result) => result?.materialized).length,
                completedCount: results.filter((result) => result?.completed).length,
                failureCount: results.filter((result) => result === null).length,
              };
            }),
          { concurrency: 4 }
        );
        return { startedAt, profileResults };
      });

      const runSweepBound = (input?: ScheduleMaterializerSweepInput) => runSweep(input).pipe(Effect.provideService(Database, database));
      const runLoop = config.enabled
        ? runWorkerLoop({
            name: "schedule-materializer",
            tickMs: config.tickMs,
            tick: runSweepBound({ config }).pipe(Effect.tap(logSweepResult), Effect.asVoid),
          })
        : Effect.logInfo("[buni/schedule-materializer] disabled").pipe(Effect.asVoid);

      return ScheduleMaterializer.of({ runSweep: runSweepBound, runLoop });
    })
  );
}

export type { ScheduleMaterializerProfileResult, ScheduleMaterializerShape, ScheduleMaterializerSweepInput, ScheduleMaterializerSweepResult };
