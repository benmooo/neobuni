import { describe, expect, layer } from "@effect/vitest";
import type { Context } from "@neobuni/api/context";
import type { Decision, DecisionCandidate } from "@neobuni/contracts";
import {
  claimActionRun,
  completeActionRun,
  createActionAuthorization,
  createActionProposal,
  createActionRun,
  createCommitment,
  createGoal,
  Database,
  getActionProposal,
  getActionRun,
  getActionRunByProposal,
  getDecisionTrace,
  getGoal,
  listActionAuthorizationsByProposal,
  listEvents,
  recordDecisionTrace,
  startActionRun,
} from "@neobuni/db";
import { resetTables, seedTestProfile, testDatabaseLayer } from "@neobuni/db/testing/test-database";
import { call } from "@orpc/server";
import { Effect, Layer } from "effect";

import { TelegramService } from "../integrations/telegram";
import { extrasRouter } from "../routers/extras";
import { captureOrpcError, createTestContext, withEffectRuntime } from "./test-support";

const defaultTelegramConfig = {
  enabled: true,
  targets: [
    {
      alias: "daily_digest",
      label: "Daily digest",
      targetType: "channel",
      enabled: true,
    },
  ],
};

const telegramState: { config: unknown } = {
  config: defaultTelegramConfig,
};

const telegramLayer = Layer.succeed(
  TelegramService,
  TelegramService.of({
    answerCallbackQuery: () => Effect.die("unexpected answerCallbackQuery"),
    editMessageText: () => Effect.die("unexpected editMessageText"),
    getEffectiveConfig: () => Effect.succeed(telegramState.config as never),
    listTargets: () => Effect.die("unexpected listTargets"),
    saveConfig: () => Effect.die("unexpected saveConfig"),
    sendMessage: () => Effect.die("unexpected sendMessage"),
  })
);

const testLayer = Layer.mergeAll(testDatabaseLayer("goal-routes"), telegramLayer);

const reset = () =>
  resetTables(
    "events",
    "action_runs",
    "action_authorizations",
    "action_proposals",
    "decision_candidates",
    "decision_feedback",
    "decisions",
    "commitments",
    "goals",
    "profiles",
    "`user`"
  );

const prepare = () =>
  Effect.gen(function* () {
    telegramState.config = defaultTelegramConfig;
    yield* reset();
    yield* seedTestProfile();
  });

const withTestContext = <A, E>(profileId: string, body: (context: Context) => Effect.Effect<A, E>) =>
  Effect.gen(function* () {
    const database = yield* Database;
    const telegram = yield* TelegramService;
    return yield* withEffectRuntime(Layer.mergeAll(Layer.succeed(Database, database), Layer.succeed(TelegramService, telegram)), (harness) =>
      body(createTestContext(profileId, harness.runtime))
    );
  });

const seedGoal = (overrides: Partial<Parameters<typeof createGoal>[0]> = {}) =>
  createGoal({
    profileId: "profile-1",
    title: "Goal",
    desiredOutcome: "Outcome",
    status: "active",
    horizon: "project",
    successCriteria: [],
    constraints: [],
    autonomyMode: "collaborate",
    planVersion: 0,
    nextReviewAt: null,
    ...overrides,
  });

const candidate = (overrides: Partial<DecisionCandidate> = {}): DecisionCandidate => ({
  id: "candidate-1",
  kind: "next_action",
  title: "Review plan",
  rationale: "Rationale",
  reversibility: "reversible",
  authority: "confirmation",
  eligible: true,
  ...overrides,
});

const seedDecision = (
  input: { candidates?: DecisionCandidate[]; goalId?: string | null; id?: string; kind?: Decision["kind"]; route?: Decision["route"] } = {}
) => {
  const route = input.route ?? "suggest";
  return recordDecisionTrace({
    decision: {
      id: input.id ?? "decision-1",
      profileId: "profile-1",
      goalId: input.goalId ?? null,
      kind: input.kind ?? "next_action",
      trigger: "test",
      stateFingerprint: "fingerprint",
      route,
      policyResult: {
        permitted: true,
        route,
        reasons: ["test"],
        policyVersion: "test-v1",
      },
    },
    candidates: input.candidates ?? [candidate()],
  });
};

describe("goal routes", () => {
  layer(testLayer)("goal routes", (it) => {
    it.effect("creates explicit goals with collaboration as the safe default", () =>
      Effect.gen(function* () {
        yield* prepare();
        const goal = yield* withTestContext("profile-1", (context) =>
          Effect.promise(() =>
            call(
              extrasRouter.goals.create,
              {
                title: "Ship Decision OS",
                desiredOutcome: "Decision traces work.",
              },
              { context }
            )
          )
        );

        expect(goal.id).toBeTruthy();
        expect(goal).toMatchObject({
          profileId: "profile-1",
          status: "draft",
          horizon: "project",
          autonomyMode: "collaborate",
        });
        expect(yield* getGoal(goal.id)).toMatchObject({
          title: "Ship Decision OS",
          status: "draft",
        });
        const events = yield* listEvents("profile-1");
        expect(events.some((event) => event.type === "goal.created" && event.payload.goalId === goal.id)).toBe(true);
      })
    );

    it.effect("returns the goal read model", () =>
      Effect.gen(function* () {
        yield* prepare();
        yield* seedGoal({ id: "goal-1" });
        const result = yield* withTestContext("profile-1", (context) => Effect.promise(() => call(extrasRouter.goals.get, { goalId: "goal-1" }, { context })));

        expect(result.goal.id).toBe("goal-1");
      })
    );

    it.effect("updates an owned goal so a draft can become active", () =>
      Effect.gen(function* () {
        yield* prepare();
        yield* seedGoal({ id: "goal-1", status: "draft" });
        const updated = yield* withTestContext("profile-1", (context) =>
          Effect.promise(() => call(extrasRouter.goals.update, { goalId: "goal-1", status: "active", nextReviewAt: null }, { context }))
        );

        expect(updated).toMatchObject({
          id: "goal-1",
          status: "active",
          nextReviewAt: null,
        });
        expect((yield* getGoal("goal-1"))?.status).toBe("active");
      })
    );

    it.effect("does not expose a goal update outside the active profile", () =>
      Effect.gen(function* () {
        yield* prepare();
        yield* seedTestProfile({
          email: "other@example.com",
          profileId: "profile-2",
          userId: "user-2",
        });
        yield* seedGoal({
          id: "other-profile-goal",
          profileId: "profile-2",
          status: "draft",
        });
        const error = yield* withTestContext("profile-1", (context) =>
          Effect.promise(() => captureOrpcError(() => call(extrasRouter.goals.update, { goalId: "other-profile-goal", status: "active" }, { context })))
        );

        expect(error.code).toBe("NOT_FOUND");
        expect((yield* getGoal("other-profile-goal"))?.status).toBe("draft");
      })
    );

    it.effect("scopes a commitment update to its owned goal", () =>
      Effect.gen(function* () {
        yield* prepare();
        yield* seedGoal({ id: "goal-1" });
        yield* createCommitment({
          id: "commitment-1",
          profileId: "profile-1",
          goalId: "goal-1",
          kind: "task",
          status: "open",
          owner: "user",
          title: "Review trace",
          dueAt: null,
          evidenceIds: [],
        });
        const updated = yield* withTestContext("profile-1", (context) =>
          Effect.promise(() =>
            call(
              extrasRouter.goals.commitments.update,
              {
                goalId: "goal-1",
                commitmentId: "commitment-1",
                status: "done",
              },
              { context }
            )
          )
        );

        expect(updated).toMatchObject({
          id: "commitment-1",
          goalId: "goal-1",
          status: "done",
        });
      })
    );

    it.effect("returns a single Now projection for active goals and open commitments", () =>
      Effect.gen(function* () {
        yield* prepare();
        yield* seedGoal({
          id: "goal-1",
          nextReviewAt: "2026-10-22T00:00:00.000Z",
        });
        yield* createCommitment({
          id: "commitment-1",
          profileId: "profile-1",
          goalId: "goal-1",
          kind: "task",
          status: "open",
          owner: "user",
          title: "Review trace",
          dueAt: null,
          evidenceIds: [],
        });
        const result = yield* withTestContext("profile-1", (context) => Effect.promise(() => call(extrasRouter.goals.now, undefined, { context })));

        expect(result).toMatchObject({
          nextReviewAt: "2026-10-22T00:00:00.000Z",
          suggestedDecisionId: null,
        });
        expect(result.openCommitments).toHaveLength(1);
        expect(result.openCommitments[0]?.id).toBe("commitment-1");
        expect(result.suggestedAction?.id).toBe("commitment:commitment-1");
      })
    );

    it.effect("records a next-action trace only after an explicit evaluation request", () =>
      Effect.gen(function* () {
        yield* prepare();
        yield* seedGoal({ id: "goal-1" });
        const result = yield* withTestContext("profile-1", (context) =>
          Effect.promise(() => call(extrasRouter.goals.nextActionEvaluations, { goalId: "goal-1" }, { context }))
        );

        expect(result.decision).toMatchObject({
          goalId: "goal-1",
          kind: "next_action",
          trigger: "explicit_now_evaluation",
          route: "stay_silent",
        });
        expect(yield* getDecisionTrace(result.decision.id)).not.toBeNull();
        const events = yield* listEvents("profile-1");
        expect(
          events.some(
            (event) => event.type === "goal.next_action_evaluated" && event.payload.decisionId === result.decision.id && event.payload.goalId === "goal-1"
          )
        ).toBe(true);
      })
    );

    it.effect("records user feedback only for candidates in the decision trace", () =>
      Effect.gen(function* () {
        yield* prepare();
        yield* seedDecision();
        const feedback = yield* withTestContext("profile-1", (context) =>
          Effect.promise(() =>
            call(
              extrasRouter.goals.decisions.feedback,
              {
                decisionId: "decision-1",
                kind: "accepted",
                candidateId: "candidate-1",
              },
              { context }
            )
          )
        );

        expect(feedback).toMatchObject({
          decisionId: "decision-1",
          candidateId: "candidate-1",
          kind: "accepted",
        });
        const trace = yield* getDecisionTrace("decision-1");
        expect(trace?.feedback.at(-1)).toMatchObject({
          id: feedback.id,
          candidateId: "candidate-1",
          kind: "accepted",
        });
      })
    );

    it.effect("creates a proposal only from an eligible candidate in the owned trace", () =>
      Effect.gen(function* () {
        yield* prepare();
        yield* seedGoal({ id: "goal-1" });
        yield* seedDecision({ goalId: "goal-1" });
        const proposal = yield* withTestContext("profile-1", (context) =>
          Effect.promise(() =>
            call(
              extrasRouter.goals.actionProposals.create,
              {
                decisionId: "decision-1",
                candidateId: "candidate-1",
                expectedOutcome: "A reviewed plan.",
              },
              { context }
            )
          )
        );

        expect(proposal).toMatchObject({
          decisionId: "decision-1",
          candidateId: "candidate-1",
          kind: "next_action",
          title: "Review plan",
          requiredAuthority: "confirmation",
          status: "proposed",
        });
        expect(yield* getActionProposal(proposal.id)).not.toBeNull();
      })
    );

    it.effect("lists only minimal configured Telegram channel targets", () =>
      Effect.gen(function* () {
        yield* prepare();
        telegramState.config = {
          enabled: true,
          botToken: "secret-token",
          targets: [
            {
              alias: "daily_digest",
              label: "Daily digest",
              targetType: "channel",
              enabled: true,
            },
            {
              alias: "team_group",
              label: "Team group",
              targetType: "group",
              enabled: true,
            },
          ],
        };
        const result = yield* withTestContext("profile-1", (context) => Effect.promise(() => call(extrasRouter.goals.telegramTargets, undefined, { context })));

        expect(result).toEqual([{ alias: "daily_digest", label: "Daily digest" }]);
      })
    );

    it.effect("creates a Telegram draft that requires a separate exact-target confirmation", () =>
      Effect.gen(function* () {
        yield* prepare();
        yield* seedGoal({ id: "goal-1" });
        const result = yield* withTestContext("profile-1", (context) =>
          Effect.promise(() =>
            call(
              extrasRouter.goals.telegramDrafts,
              {
                goalId: "goal-1",
                targetAlias: "daily_digest",
                text: "今日摘要",
                expectedOutcome: "指定频道收到摘要。",
              },
              { context }
            )
          )
        );

        expect(result.decision).toMatchObject({
          kind: "planning_escalation",
          route: "request_confirmation",
          goalId: "goal-1",
        });
        expect(result.decision.stateFingerprint).toHaveLength(32);
        expect(result.proposal).toMatchObject({
          decisionId: result.decision.id,
          kind: "telegram_message",
          reversibility: "irreversible",
          requiredAuthority: "confirmation",
          input: {
            operation: "telegram_message_send",
            targetAlias: "daily_digest",
            targetId: null,
          },
        });
        expect(yield* getActionProposal(result.proposal.id)).not.toBeNull();
        const events = yield* listEvents("profile-1");
        expect(events.some((event) => event.type === "telegram_draft.created" && event.payload.proposalId === result.proposal.id)).toBe(true);
      })
    );

    it.effect("rejects non-channel and raw-ID Telegram draft targets", () =>
      Effect.gen(function* () {
        yield* prepare();
        telegramState.config = {
          enabled: true,
          botToken: "secret-token",
          targets: [
            {
              alias: "daily_digest",
              label: "Daily digest",
              targetType: "channel",
              enabled: true,
            },
            {
              alias: "team_group",
              label: "Team group",
              targetType: "group",
              enabled: true,
            },
          ],
        };
        const errors = yield* withTestContext("profile-1", (context) =>
          Effect.promise(async () => ({
            group: await captureOrpcError(() =>
              call(
                extrasRouter.goals.telegramDrafts,
                {
                  targetAlias: "team_group",
                  text: "今日摘要",
                  expectedOutcome: "指定频道收到摘要。",
                },
                { context }
              )
            ),
            rawId: await captureOrpcError(() =>
              call(
                extrasRouter.goals.telegramDrafts,
                {
                  targetId: "-1001",
                  text: "今日摘要",
                  expectedOutcome: "指定频道收到摘要。",
                },
                { context }
              )
            ),
          }))
        );

        expect(errors.group.code).toBe("UNPROCESSABLE_CONTENT");
        expect(errors.rawId.code).toBe("UNPROCESSABLE_CONTENT");
      })
    );

    it.effect("rejects execution authorization for a non-reversible proposal", () =>
      Effect.gen(function* () {
        yield* prepare();
        yield* seedDecision({
          candidates: [candidate({ reversibility: "irreversible" })],
        });
        yield* createActionProposal({
          id: "proposal-1",
          profileId: "profile-1",
          goalId: null,
          decisionId: "decision-1",
          candidateId: "candidate-1",
          kind: "commitment_followup",
          title: "Review plan",
          expectedOutcome: "A reviewed plan.",
          reversibility: "irreversible",
          requiredAuthority: "confirmation",
          input: {},
          status: "proposed",
        });
        const error = yield* withTestContext("profile-1", (context) =>
          Effect.promise(() =>
            captureOrpcError(() => call(extrasRouter.goals.actionProposals.authorize, { proposalId: "proposal-1", mode: "execute" }, { context }))
          )
        );

        expect(error.code).toBe("UNPROCESSABLE_CONTENT");
        expect(yield* listActionAuthorizationsByProposal("profile-1", "proposal-1")).toEqual([]);
      })
    );

    it.effect("queues only a candidate-bound run with an active execution authorization", () =>
      Effect.gen(function* () {
        yield* prepare();
        yield* seedDecision({
          candidates: [candidate({ id: "commitment:commitment-1" })],
        });
        yield* createActionProposal({
          id: "proposal-1",
          profileId: "profile-1",
          goalId: null,
          decisionId: "decision-1",
          candidateId: "commitment:commitment-1",
          kind: "commitment_followup",
          title: "Review plan",
          expectedOutcome: "A reviewed plan.",
          reversibility: "reversible",
          requiredAuthority: "confirmation",
          input: {},
          status: "authorized",
        });
        yield* createActionAuthorization({
          id: "authorization-1",
          proposalId: "proposal-1",
          profileId: "profile-1",
          mode: "execute",
          grantedBy: "user",
          constraints: {},
          expiresAt: null,
        });
        const actionRun = yield* withTestContext("profile-1", (context) =>
          Effect.promise(() =>
            call(
              extrasRouter.goals.actionProposals.createRun,
              {
                proposalId: "proposal-1",
                authorizationId: "authorization-1",
                input: {
                  operation: "commitment_status_update",
                  commitmentId: "commitment-1",
                  expectedStatus: "open",
                  nextStatus: "done",
                },
              },
              { context }
            )
          )
        );

        expect(actionRun).toMatchObject({
          proposalId: "proposal-1",
          authorizationId: "authorization-1",
          profileId: "profile-1",
          status: "queued",
          input: {
            operation: "commitment_status_update",
            commitmentId: "commitment-1",
          },
        });
        expect(yield* getActionRunByProposal("proposal-1")).toMatchObject({
          id: actionRun.id,
          proposalId: "proposal-1",
        });
      })
    );

    it.effect("records user confirmation of a Telegram platform receipt", () =>
      Effect.gen(function* () {
        yield* prepare();
        yield* seedDecision({
          candidates: [candidate({ id: "commitment:commitment-1" })],
        });
        yield* createActionProposal({
          id: "proposal-1",
          profileId: "profile-1",
          goalId: null,
          decisionId: "decision-1",
          candidateId: "commitment:commitment-1",
          kind: "commitment_followup",
          title: "Review plan",
          expectedOutcome: "A reviewed plan.",
          reversibility: "reversible",
          requiredAuthority: "confirmation",
          input: {},
          status: "completed",
        });
        yield* createActionAuthorization({
          id: "authorization-1",
          proposalId: "proposal-1",
          profileId: "profile-1",
          mode: "execute",
          grantedBy: "user",
          constraints: {},
          expiresAt: null,
        });
        const nowIso = "2026-06-01T00:00:00.000Z";
        yield* createActionRun({
          id: "action-run-1",
          profileId: "profile-1",
          proposalId: "proposal-1",
          authorizationId: "authorization-1",
          input: {
            operation: "commitment_status_update",
            commitmentId: "commitment-1",
            expectedStatus: "open",
            nextStatus: "done",
          },
        });
        yield* claimActionRun({
          actionRunId: "action-run-1",
          nowIso,
          leaseOwner: "worker",
          leaseExpiresAt: "2026-06-01T00:05:00.000Z",
        });
        yield* startActionRun("action-run-1", nowIso);
        yield* completeActionRun(
          "action-run-1",
          { operation: "telegram_message_send", messageId: "123" },
          {
            kind: "telegram_send_message",
            status: "external_unconfirmed",
            confirmedAt: null,
            evidence: {},
          },
          nowIso
        );
        const actionRun = yield* withTestContext("profile-1", (context) =>
          Effect.promise(() => call(extrasRouter.goals.actionRuns.confirmReceipt, { actionRunId: "action-run-1" }, { context }))
        );

        expect(actionRun).toMatchObject({
          id: "action-run-1",
          proposalId: "proposal-1",
          receipt: {
            kind: "telegram_send_message",
            status: "external_confirmed",
          },
        });
        expect(actionRun.receipt?.confirmedAt).toBeTruthy();
        expect((yield* getActionRun("action-run-1"))?.receipt?.status).toBe("external_confirmed");
      })
    );
  });
});
