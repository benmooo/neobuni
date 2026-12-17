import { describe, expect, it } from "@effect/vitest";
import { createCommitment, createGoal, listEvents, recordDecisionTrace } from "@neobuni/db";
import { seedTestProfile, testDatabaseLayer } from "@neobuni/db/testing/test-database";
import { Effect, Layer } from "effect";
import { AppConfig, buildAppConfig } from "../config";
import { ENV } from "../env.server";
import { InitiativeWorker } from "./initiative-worker";

const nowIso = "2026-10-21T00:00:00.000Z";
const baseWorkers = buildAppConfig(ENV, {}).workers;
const makeLayer = (minReviewIntervalMs = 60_000) =>
  InitiativeWorker.layer.pipe(
    Layer.provide(
      AppConfig.layerTest({
        workers: {
          ...baseWorkers,
          initiative: { enabled: true, tickMs: 10_000, minReviewIntervalMs },
        },
      })
    ),
    Layer.provideMerge(testDatabaseLayer("initiative-worker"))
  );
const seedGoal = () =>
  Effect.gen(function* () {
    yield* seedTestProfile({ email: "initiative@example.com" });
    return yield* createGoal({
      id: "goal-1",
      profileId: "profile-1",
      title: "Ship",
      desiredOutcome: "Done",
      status: "active",
      horizon: "project",
      successCriteria: [],
      constraints: [],
      autonomyMode: "collaborate",
      planVersion: 0,
      nextReviewAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  });

describe("InitiativeWorker", () => {
  it.effect("enables advisory reviews by default", () =>
    Effect.gen(function* () {
      const config = yield* AppConfig;
      expect(config.workers.initiative.enabled).toBe(true);
    }).pipe(Effect.provide(AppConfig.layerTest()))
  );

  it.effect("records an advisory decision for an unreviewed active goal", () =>
    Effect.gen(function* () {
      const goal = yield* seedGoal();
      yield* createCommitment({
        id: "commitment-1",
        profileId: "profile-1",
        goalId: goal.id,
        kind: "task",
        status: "open",
        owner: "buni",
        title: "Ship",
        dueAt: null,
        evidenceIds: [],
      });
      const worker = yield* InitiativeWorker;
      const result = yield* worker.runSweep({ nowIso });
      expect(result.profileResults).toEqual([{ profileId: "profile-1", evaluatedDecisionIds: [expect.any(String)] }]);
      const events = yield* listEvents("profile-1");
      expect(events.map((event) => event.type)).toEqual(["goal.initiative_evaluated"]);
      expect(events[0]?.payload).toMatchObject({
        goalId: goal.id,
        decisionId: result.profileResults[0]?.evaluatedDecisionIds[0],
        route: "suggest",
      });
    }).pipe(Effect.provide(makeLayer()))
  );

  it.effect("does not evaluate a goal whose last decision is still inside the interval", () =>
    Effect.gen(function* () {
      const goal = yield* seedGoal();
      yield* recordDecisionTrace({
        decision: {
          profileId: "profile-1",
          goalId: goal.id,
          kind: "next_action",
          trigger: "test",
          stateFingerprint: "state",
          route: "stay_silent",
          policyResult: { permitted: true, route: "stay_silent", reasons: [], policyVersion: "v1" },
          createdAt: nowIso,
        },
        candidates: [],
      });
      const worker = yield* InitiativeWorker;
      const result = yield* worker.runSweep({ nowIso });
      expect(result.profileResults).toEqual([{ profileId: "profile-1", evaluatedDecisionIds: [] }]);
      expect(yield* listEvents("profile-1")).toEqual([]);
    }).pipe(Effect.provide(makeLayer()))
  );
});
