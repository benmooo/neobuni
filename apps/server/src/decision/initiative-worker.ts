import { isGoalReviewDue } from "@neobuni/core";
import { appendEvent, Database, type DbFailure, listActiveProfiles, listCommitments, listDecisionTracesByGoal, listGoals } from "@neobuni/db";
import { Clock, Context, Effect, Layer } from "effect";

import { AppConfig, type InitiativeWorkerConfig } from "../config";
import { runWorkerLoop } from "../effect/worker-loop";
import { recordNextActionEvaluation } from "./next-action-evaluation-service";

interface InitiativeWorkerProfileResult {
  evaluatedDecisionIds: string[];
  profileId: string;
}
interface InitiativeWorkerSweepResult {
  profileResults: InitiativeWorkerProfileResult[];
  startedAt: string;
}
interface InitiativeWorkerSweepInput {
  config?: InitiativeWorkerConfig;
  nowIso?: string;
}
interface InitiativeWorkerShape {
  readonly runLoop: Effect.Effect<void>;
  readonly runSweep: (input?: InitiativeWorkerSweepInput) => Effect.Effect<InitiativeWorkerSweepResult, DbFailure>;
}

export class InitiativeWorker extends Context.Service<InitiativeWorker, InitiativeWorkerShape>()("@neobuni/server/InitiativeWorker") {
  static readonly layer: Layer.Layer<InitiativeWorker, never, AppConfig | Database> = Layer.effect(
    InitiativeWorker,
    Effect.gen(function* () {
      const database = yield* Database;
      const config = (yield* AppConfig).workers.initiative;

      const runSweep = Effect.fn("InitiativeWorker.runSweep")(function* (input?: InitiativeWorkerSweepInput) {
        const effectiveConfig = input?.config ?? config;
        const nowIso = input?.nowIso ?? new Date(yield* Clock.currentTimeMillis).toISOString();
        const profiles = yield* listActiveProfiles();
        const profileResults = yield* Effect.forEach(
          profiles,
          (profile) =>
            Effect.gen(function* () {
              const [goals, commitments] = yield* Effect.all([listGoals(profile.id, "active"), listCommitments(profile.id)], { concurrency: "unbounded" });
              const withLatest = yield* Effect.forEach(
                goals,
                (goal) => listDecisionTracesByGoal(profile.id, goal.id).pipe(Effect.map((traces) => ({ goal, latest: traces[0] ?? null }))),
                { concurrency: "unbounded" }
              );
              const dueGoals = withLatest
                .filter(({ goal, latest }) =>
                  isGoalReviewDue({
                    goal,
                    lastDecisionAt: latest?.createdAt ?? null,
                    nowIso,
                    minIntervalMs: effectiveConfig.minReviewIntervalMs,
                  })
                )
                .map(({ goal }) => goal);
              const evaluatedDecisionIds = yield* Effect.forEach(
                dueGoals,
                (goal) =>
                  Effect.gen(function* () {
                    const data = yield* recordNextActionEvaluation({
                      profileId: profile.id,
                      goals,
                      commitments,
                      goalId: goal.id,
                      trigger: "scheduled_goal_review",
                    });
                    yield* appendEvent(profile.id, "goal.initiative_evaluated", {
                      goalId: goal.id,
                      decisionId: data.decision.id,
                      route: data.decision.route,
                    });
                    return data.decision.id;
                  }),
                { concurrency: "unbounded" }
              );
              return { profileId: profile.id, evaluatedDecisionIds };
            }),
          { concurrency: "unbounded" }
        );
        return { startedAt: nowIso, profileResults };
      });

      const runSweepBound = (input?: InitiativeWorkerSweepInput) => runSweep(input).pipe(Effect.provideService(Database, database));
      const runLoop = config.enabled
        ? runWorkerLoop({
            name: "initiative-worker",
            tickMs: config.tickMs,
            tick: runSweepBound({ config }).pipe(Effect.asVoid),
          })
        : Effect.logInfo("[buni/initiative-worker] disabled").pipe(Effect.asVoid);

      return InitiativeWorker.of({ runSweep: runSweepBound, runLoop });
    })
  );
}

export type { InitiativeWorkerProfileResult, InitiativeWorkerShape, InitiativeWorkerSweepInput, InitiativeWorkerSweepResult };
