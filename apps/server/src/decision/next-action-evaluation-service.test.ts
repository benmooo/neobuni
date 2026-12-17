import { describe, expect, it } from "@effect/vitest";
import { createGoal, type Database, getDecisionTrace } from "@neobuni/db";
import { seedTestProfile, testDatabaseLayer } from "@neobuni/db/testing/test-database";
import { Effect } from "effect";
import { recordNextActionEvaluation } from "./next-action-evaluation-service";

const goal = {
  id: "goal-1",
  profileId: "profile-1",
  title: "Ship",
  desiredOutcome: "Ship the work",
  status: "active" as const,
  horizon: "project" as const,
  successCriteria: [],
  constraints: [],
  autonomyMode: "collaborate" as const,
  planVersion: 0,
  nextReviewAt: null,
  createdAt: "2026-10-21T00:00:00.000Z",
  updatedAt: "2026-10-21T00:00:00.000Z",
};
const seed = (email: string) =>
  Effect.gen(function* () {
    yield* seedTestProfile({ email });
    yield* createGoal({ ...goal, successCriteria: [], constraints: [] });
  });
const run = <A, E>(effect: Effect.Effect<A, E, Database>, name: string) => Effect.provide(effect, testDatabaseLayer(`next-action-evaluation-${name}`));

describe("recordNextActionEvaluation", () => {
  it.effect("selects the highest-priority commitment and records an advisory trace", () =>
    run(
      Effect.gen(function* () {
        yield* seed("next-action@example.com");
        const result = yield* recordNextActionEvaluation({
          profileId: "profile-1",
          goals: [goal],
          commitments: [
            {
              id: "blocked",
              profileId: "profile-1",
              goalId: "goal-1",
              kind: "dependency",
              status: "blocked",
              owner: "external",
              title: "Wait for API",
              dueAt: null,
              evidenceIds: [],
              createdAt: goal.createdAt,
              updatedAt: goal.updatedAt,
            },
          ],
          goalId: "goal-1",
          trigger: "explicit_now_evaluation",
        });
        expect(result.suggestedAction?.id).toBe("commitment:blocked");
        expect(result.decision.route).toBe("suggest");
        expect(result.decision.policyResult.reasons).toEqual(["advisory_next_action_only"]);
        const trace = yield* getDecisionTrace(result.decision.id);
        expect(trace?.candidates).toHaveLength(1);
        expect(trace?.decision.policyResult.reasons).toEqual(["advisory_next_action_only"]);
      }),
      "suggest"
    )
  );

  it.effect("stays silent when there is no eligible commitment", () =>
    run(
      Effect.gen(function* () {
        yield* seed("next-action-silent@example.com");
        const result = yield* recordNextActionEvaluation({
          profileId: "profile-1",
          goals: [goal],
          commitments: [],
          goalId: "goal-1",
          trigger: "scheduled_goal_review",
        });
        expect(result.suggestedAction).toBeNull();
        expect(result.decision.route).toBe("stay_silent");
        expect(result.decision.policyResult.reasons).toEqual(["no_eligible_candidate"]);
      }),
      "silent"
    )
  );
});
