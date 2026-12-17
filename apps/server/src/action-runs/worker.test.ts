import { describe, expect, it } from "@effect/vitest";
import {
  createActionAuthorization,
  createActionProposal,
  createActionRun,
  createCommitment,
  createGoal,
  getActionProposal,
  getActionRun,
  listCommitments,
  listEvents,
  recordDecisionTrace,
  revokeActionAuthorization,
} from "@neobuni/db";
import { seedTestProfile, testDatabaseLayer } from "@neobuni/db/testing/test-database";
import { Effect, Layer } from "effect";
import { type ActionRunWorkerConfig, AppConfig, buildAppConfig } from "../config";
import { ENV } from "../env.server";
import { TelegramService } from "../integrations/telegram";
import { ActionRunWorker } from "./worker";

const nowIso = "2026-10-21T00:00:00.000Z";
const baseWorkers = buildAppConfig(ENV, {}).workers;
const configLayer = (overrides: Partial<ActionRunWorkerConfig> = {}) =>
  AppConfig.layerTest({ workers: { ...baseWorkers, actionRun: { ...baseWorkers.actionRun, ...overrides } } });
const makeLayer = (
  handlers: {
    getEffectiveConfig?: (profileId: string) => Effect.Effect<unknown, unknown>;
    sendMessage?: (profileId: string, input: unknown) => Effect.Effect<unknown, unknown>;
  } = {}
) =>
  ActionRunWorker.layer.pipe(
    Layer.provide(configLayer()),
    Layer.provide(
      Layer.succeed(
        TelegramService,
        TelegramService.of({
          answerCallbackQuery: () => Effect.void,
          editMessageText: () => Effect.void,
          getEffectiveConfig: handlers.getEffectiveConfig ?? (() => Effect.succeed({ enabled: true, targets: [] })),
          listTargets: () => Effect.succeed([]),
          saveConfig: () => Effect.die(new Error("unused")),
          sendMessage: handlers.sendMessage ?? (() => Effect.die(new Error("unexpected telegram send"))),
        } as never)
      )
    ),
    Layer.provideMerge(testDatabaseLayer("action-runs-worker"))
  );
const seedBase = (email: string) =>
  Effect.gen(function* () {
    yield* seedTestProfile({ email });
    const goal = yield* createGoal({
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
    });
    const decision = yield* recordDecisionTrace({
      decision: {
        id: "decision-1",
        profileId: "profile-1",
        goalId: goal.id,
        kind: "next_action",
        trigger: "test",
        stateFingerprint: "state",
        route: "suggest",
        policyResult: { permitted: true, route: "suggest", reasons: [], policyVersion: "v1" },
      },
      candidates: [],
    });
    return { decision, goal };
  });
const seedLocal = (revoked = false) =>
  Effect.gen(function* () {
    const { decision, goal } = yield* seedBase(`action-local-${revoked ? "revoked" : "ok"}@example.com`);
    yield* createCommitment({
      id: "commitment-1",
      profileId: "profile-1",
      goalId: goal.id,
      kind: "task",
      status: "open",
      owner: "user",
      title: "Commitment",
      dueAt: null,
      evidenceIds: [],
    });
    const proposal = yield* createActionProposal({
      id: "proposal-1",
      profileId: "profile-1",
      goalId: goal.id,
      decisionId: decision.id,
      candidateId: "commitment:commitment-1",
      kind: "commitment_followup",
      title: "推进：Commitment",
      expectedOutcome: "Commitment advances.",
      reversibility: "reversible",
      requiredAuthority: "suggest",
      input: {},
      status: "authorized",
    });
    const authorization = yield* createActionAuthorization({
      id: "authorization-1",
      proposalId: proposal.id,
      profileId: "profile-1",
      mode: "execute",
      grantedBy: "user",
      constraints: {},
      expiresAt: null,
    });
    if (revoked) {
      yield* revokeActionAuthorization("profile-1", authorization.id, nowIso);
    }
    const actionRun = yield* createActionRun({
      id: "run-1",
      profileId: "profile-1",
      proposalId: proposal.id,
      authorizationId: authorization.id,
      input: { operation: "commitment_status_update", commitmentId: "commitment-1", expectedStatus: "open", nextStatus: "done" },
      createdAt: nowIso,
    });
    return { actionRun };
  });
const seedTelegram = () =>
  Effect.gen(function* () {
    const { decision, goal } = yield* seedBase("action-telegram@example.com");
    const proposal = yield* createActionProposal({
      id: "proposal-1",
      profileId: "profile-1",
      goalId: goal.id,
      decisionId: decision.id,
      candidateId: "telegram:daily_summary",
      kind: "telegram_message",
      title: "Send daily summary",
      expectedOutcome: "Summary delivered.",
      reversibility: "irreversible",
      requiredAuthority: "suggest",
      input: { messageKind: "daily_summary", targetAlias: "daily_digest", targetId: null, text: "Daily summary" },
      status: "authorized",
    });
    const authorization = yield* createActionAuthorization({
      id: "authorization-1",
      proposalId: proposal.id,
      profileId: "profile-1",
      mode: "execute",
      grantedBy: "user",
      constraints: { platform: "telegram", targetAlias: "daily_digest", requiresConfirmation: true },
      expiresAt: null,
    });
    const actionRun = yield* createActionRun({
      id: "run-1",
      profileId: "profile-1",
      proposalId: proposal.id,
      authorizationId: authorization.id,
      input: { operation: "telegram_message_send", messageKind: "daily_summary", targetAlias: "daily_digest", targetId: null, text: "Daily summary" },
      createdAt: nowIso,
    });
    return { actionRun };
  });
const eventTypes = () => Effect.map(listEvents("profile-1"), (events) => events.map((event) => event.type).sort());

describe("ActionRunWorker", () => {
  it.effect("applies a candidate-bound local reversible action and records receipt", () =>
    Effect.gen(function* () {
      const { actionRun } = yield* seedLocal();
      const worker = yield* ActionRunWorker;
      expect(yield* worker.executeClaimed({ nowIso, actionRun, workerId: "worker-1" })).toEqual({ claimed: true, succeeded: true, failed: false });
      expect(yield* getActionRun("run-1")).toMatchObject({
        status: "succeeded",
        result: { operation: "commitment_status_update", nextStatus: "done" },
        receipt: { kind: "local_commitment_state_updated", status: "local_confirmed" },
      });
      expect(yield* getActionProposal("proposal-1")).toMatchObject({ status: "completed" });
      expect(yield* listCommitments("profile-1")).toMatchObject([{ id: "commitment-1", status: "done" }]);
      expect(yield* eventTypes()).toEqual(["action_run.started", "action_run.succeeded"]);
    }).pipe(Effect.provide(makeLayer()))
  );

  it.effect("fails before mutation when execution authorization is revoked", () =>
    Effect.gen(function* () {
      const { actionRun } = yield* seedLocal(true);
      const worker = yield* ActionRunWorker;
      expect(yield* worker.executeClaimed({ nowIso, actionRun, workerId: "worker-1" })).toEqual({ claimed: true, succeeded: false, failed: true });
      expect(yield* getActionRun("run-1")).toMatchObject({
        status: "failed",
        error: { message: "Authorization is no longer eligible for execution" },
      });
      expect(yield* listCommitments("profile-1")).toMatchObject([{ id: "commitment-1", status: "open" }]);
      expect(yield* eventTypes()).toEqual(["action_run.failed", "action_run.started"]);
    }).pipe(Effect.provide(makeLayer()))
  );

  it.effect("records Telegram transport acceptance as awaiting external confirmation", () =>
    Effect.gen(function* () {
      const { actionRun } = yield* seedTelegram();
      const worker = yield* ActionRunWorker;
      expect(yield* worker.executeClaimed({ nowIso, actionRun, workerId: "worker-1" })).toEqual({ claimed: true, succeeded: true, failed: false });
      expect(yield* getActionRun("run-1")).toMatchObject({
        status: "succeeded",
        result: { operation: "telegram_message_send", messageId: "42" },
        receipt: { kind: "telegram_send_message", status: "external_unconfirmed" },
      });
      expect(yield* getActionProposal("proposal-1")).toMatchObject({ status: "completed" });
      expect(yield* eventTypes()).toEqual(["action_run.awaiting_confirmation", "action_run.started"]);
    }).pipe(
      Effect.provide(
        makeLayer({
          getEffectiveConfig: () => Effect.succeed({ enabled: true, targets: [{ alias: "daily_digest", targetType: "channel", enabled: true }] }),
          sendMessage: () =>
            Effect.succeed({
              delivered: true,
              messageId: "42",
              target: { platform: "telegram", targetAlias: "daily_digest", targetId: "-100" },
              preview: "Daily summary",
            }),
        })
      )
    )
  );

  it.effect("does not send if the authorized alias is no longer a configured channel", () => {
    const sent = { value: false };
    return Effect.gen(function* () {
      const { actionRun } = yield* seedTelegram();
      const worker = yield* ActionRunWorker;
      expect(yield* worker.executeClaimed({ nowIso, actionRun, workerId: "worker-1" })).toEqual({ claimed: true, succeeded: false, failed: true });
      expect(sent.value).toBe(false);
      expect(yield* getActionRun("run-1")).toMatchObject({
        status: "failed",
        error: { message: "Telegram target is no longer an enabled configured channel" },
      });
    }).pipe(
      Effect.provide(
        makeLayer({
          getEffectiveConfig: () => Effect.succeed({ enabled: true, targets: [{ alias: "daily_digest", targetType: "group", enabled: true }] }),
          sendMessage: () =>
            Effect.sync(() => {
              sent.value = true;
            }),
        })
      )
    );
  });
});
