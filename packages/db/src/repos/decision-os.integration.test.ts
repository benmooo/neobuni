import { expect, layer } from "@effect/vitest";
import { Effect } from "effect";

import { Database, fromPromise } from "../client";
import { resetTables, seedTestProfile, testDatabaseLayer } from "../testing/test-database";
import { createActionAuthorization, createActionProposal, listActionAuthorizationsByProposal } from "./action-proposals";
import {
  claimActionRun,
  completeActionRun,
  confirmActionRunReceipt,
  createActionRun,
  getActionRun,
  listClaimableActionRuns,
  startActionRun,
} from "./action-runs";
import { getDecisionTrace, recordDecisionFeedback, recordDecisionTrace } from "./decisions";
import { createCommitment, createGoal } from "./goals";

const reset = () =>
  resetTables(
    "action_runs",
    "action_authorizations",
    "action_proposals",
    "decision_feedback",
    "decision_judgments",
    "decision_candidates",
    "decisions",
    "commitments",
    "goals",
    "profiles",
    "`user`"
  );

layer(testDatabaseLayer("decision-os"))("Decision OS repositories", (it) => {
  it.effect("persists a goal, commitment, and replayable decision trace", () =>
    Effect.gen(function* () {
      yield* reset();
      yield* seedTestProfile({ email: "decision@example.com" });
      const goal = yield* createGoal({
        profileId: "profile-1",
        title: "Ship Decision OS",
        desiredOutcome: "A traceable decision foundation exists.",
        status: "active",
        horizon: "project",
        successCriteria: [{ id: "criterion-1", description: "Trace stored", satisfied: false }],
        constraints: [],
        autonomyMode: "collaborate",
        planVersion: 0,
        nextReviewAt: null,
      });
      const commitment = yield* createCommitment({
        profileId: "profile-1",
        goalId: goal.id,
        kind: "task",
        status: "open",
        owner: "buni",
        title: "Persist decision trace",
        dueAt: null,
        evidenceIds: [],
      });
      expect(commitment.goalId).toBe(goal.id);
      const decision = yield* recordDecisionTrace({
        decision: {
          profileId: "profile-1",
          goalId: goal.id,
          kind: "initiative",
          trigger: "goal_created",
          stateFingerprint: "state-v1",
          route: "suggest",
          policyResult: {
            permitted: true,
            route: "suggest",
            reasons: ["not_reversible"],
            policyVersion: "v1",
          },
        },
        candidates: [
          {
            id: "candidate-1",
            kind: "next_action",
            title: "Implement storage",
            rationale: "Unblocks the foundation",
            reversibility: "reversible",
            authority: "suggest",
            eligible: true,
          },
        ],
      });
      const trace = yield* getDecisionTrace(decision.id);
      expect(trace?.decision.policyResult.reasons).toEqual(["not_reversible"]);
      expect(trace?.candidates).toHaveLength(1);
      yield* recordDecisionFeedback({
        decisionId: decision.id,
        profileId: "profile-1",
        kind: "accepted",
        candidateId: "candidate-1",
        note: "Proceed.",
      });
      expect((yield* getDecisionTrace(decision.id))?.feedback).toMatchObject([{ kind: "accepted", candidateId: "candidate-1" }]);
      const proposal = yield* createActionProposal({
        profileId: "profile-1",
        goalId: goal.id,
        decisionId: decision.id,
        candidateId: "candidate-1",
        kind: "next_action",
        title: "Implement storage",
        expectedOutcome: "A reviewable proposal exists.",
        reversibility: "reversible",
        requiredAuthority: "confirmation",
        input: { source: "test" },
        status: "proposed",
      });
      const authorization = yield* createActionAuthorization({
        proposalId: proposal.id,
        profileId: "profile-1",
        mode: "request_confirmation",
        grantedBy: "user",
        constraints: { expires: "one review" },
        expiresAt: null,
      });
      expect(yield* listActionAuthorizationsByProposal("profile-1", proposal.id)).toMatchObject([{ proposalId: proposal.id, mode: "request_confirmation" }]);
      const actionRun = yield* createActionRun({
        profileId: "profile-1",
        proposalId: proposal.id,
        authorizationId: authorization.id,
        input: {
          operation: "commitment_status_update",
          commitmentId: commitment.id,
          expectedStatus: "open",
          nextStatus: "done",
        },
      });
      expect(yield* getActionRun(actionRun.id)).toMatchObject({
        proposalId: proposal.id,
        status: "queued",
        idempotencyKey: `action-run:${actionRun.id}`,
        checkpoint: { phase: "queued" },
      });
      const firstClaim = yield* claimActionRun({
        actionRunId: actionRun.id,
        nowIso: "2026-10-21T00:00:00.000Z",
        leaseOwner: "worker-1",
        leaseExpiresAt: "2026-10-21T00:00:30.000Z",
      });
      const competingClaim = yield* claimActionRun({
        actionRunId: actionRun.id,
        nowIso: "2026-10-21T00:00:00.000Z",
        leaseOwner: "worker-2",
        leaseExpiresAt: "2026-10-21T00:00:30.000Z",
      });
      expect(firstClaim?.leaseOwner).toBe("worker-1");
      expect(firstClaim?.checkpoint).toMatchObject({ phase: "claimed" });
      expect(competingClaim).toBeNull();
      expect(
        yield* listClaimableActionRuns({
          profileId: "profile-1",
          nowIso: "2026-10-21T00:01:00.000Z",
          limit: 10,
        })
      ).toMatchObject([{ id: actionRun.id, status: "claimed" }]);
      expect(yield* startActionRun(actionRun.id, "2026-10-21T00:01:00.000Z")).toMatchObject({ status: "running", checkpoint: { phase: "running" } });
      yield* completeActionRun(
        actionRun.id,
        { operation: "commitment_status_update" },
        {
          kind: "local_commitment_state_updated",
          status: "local_confirmed",
          confirmedAt: "2026-10-21T00:01:01.000Z",
          evidence: { commitmentId: commitment.id },
        },
        "2026-10-21T00:01:01.000Z"
      );
      expect(yield* getActionRun(actionRun.id)).toMatchObject({
        status: "succeeded",
        checkpoint: { phase: "completed" },
        receipt: { kind: "local_commitment_state_updated", status: "local_confirmed" },
      });
      const { client } = yield* Database;
      yield* fromPromise("seedUnconfirmedReceipt", () =>
        client.execute({
          sql: "UPDATE action_runs SET receipt_json = ? WHERE id = ?",
          args: [
            JSON.stringify({
              kind: "telegram_send_message",
              status: "external_unconfirmed",
              confirmedAt: null,
              evidence: { messageId: "telegram-message-1" },
            }),
            actionRun.id,
          ],
        })
      );
      expect(yield* confirmActionRunReceipt(actionRun.id, "2026-10-21T00:01:02.000Z")).toMatchObject({
        checkpoint: { phase: "externally_confirmed" },
        receipt: {
          kind: "telegram_send_message",
          status: "external_confirmed",
          confirmedAt: "2026-10-21T00:01:02.000Z",
        },
      });
      expect(yield* confirmActionRunReceipt(actionRun.id)).toBeNull();
    })
  );
});
