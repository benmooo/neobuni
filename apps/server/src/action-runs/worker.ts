import { isActionAuthorizedForExecution, isProposalInputBoundToCandidate } from "@neobuni/core";
import {
  appendEvent,
  claimActionRun,
  completeActionRun,
  Database,
  type DbFailure,
  failActionRun,
  getActionAuthorization,
  getActionProposal,
  listActiveProfiles,
  listClaimableActionRuns,
  startActionRun,
  updateActionProposalStatus,
  updateCommitmentStatus,
} from "@neobuni/db";
import { Clock, Context, Effect, Layer } from "effect";

import { type ActionRunWorkerConfig, AppConfig } from "../config";
import { runWorkerLoop } from "../effect/worker-loop";
import { TelegramService, type TelegramServiceError } from "../integrations/telegram";

interface ActionRunExecutionResult {
  claimed: boolean;
  failed: boolean;
  succeeded: boolean;
}
interface ActionRunExecutionInput {
  actionRun: Effect.Success<ReturnType<typeof listClaimableActionRuns>>[number];
  config?: ActionRunWorkerConfig;
  nowIso: string;
  workerId: string;
}
interface ActionRunSweepInput {
  config?: ActionRunWorkerConfig;
  nowIso?: string;
  profileIds?: readonly string[];
}
interface ActionRunSweepResult {
  profileResults: Array<{ claimableCount: number; failedCount: number; profileId: string; succeededCount: number }>;
  startedAt: string;
}
interface ActionRunWorkerShape {
  readonly executeClaimed: (input: ActionRunExecutionInput) => Effect.Effect<ActionRunExecutionResult, DbFailure | TelegramServiceError>;
  readonly runLoop: Effect.Effect<void>;
  readonly runSweep: (input?: ActionRunSweepInput) => Effect.Effect<ActionRunSweepResult, DbFailure | TelegramServiceError>;
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : typeof error === "object" && error !== null && "message" in error ? String(error.message) : String(error);
const failClaimedActionRun = Effect.fnUntraced(function* (input: { actionRunId: string; message: string; profileId: string; proposalId: string }) {
  yield* failActionRun(input.actionRunId, { message: input.message }, new Date().toISOString());
  yield* appendEvent(input.profileId, "action_run.failed", {
    actionRunId: input.actionRunId,
    proposalId: input.proposalId,
    error: input.message,
  });
  return { claimed: true, succeeded: false, failed: true };
});

export class ActionRunWorker extends Context.Service<ActionRunWorker, ActionRunWorkerShape>()("@neobuni/server/ActionRunWorker") {
  static readonly layer: Layer.Layer<ActionRunWorker, never, AppConfig | Database | TelegramService> = Layer.effect(
    ActionRunWorker,
    Effect.gen(function* () {
      const database = yield* Database;
      const telegram = yield* TelegramService;
      const config = (yield* AppConfig).workers.actionRun;

      const executeClaimed = Effect.fn("ActionRunWorker.executeClaimed")(function* (input: ActionRunExecutionInput) {
        const effectiveConfig = input.config ?? config;
        const claimed = yield* claimActionRun({
          actionRunId: input.actionRun.id,
          nowIso: input.nowIso,
          leaseOwner: input.workerId,
          leaseExpiresAt: new Date(Date.parse(input.nowIso) + effectiveConfig.leaseMs).toISOString(),
        });
        if (!claimed) {
          return { claimed: false, succeeded: false, failed: false };
        }
        const started = yield* startActionRun(claimed.id, input.nowIso);
        if (!started) {
          return { claimed: true, succeeded: false, failed: false };
        }
        yield* appendEvent(claimed.profileId, "action_run.started", { actionRunId: claimed.id, proposalId: claimed.proposalId });
        const fail = (message: string) =>
          failClaimedActionRun({ actionRunId: claimed.id, profileId: claimed.profileId, proposalId: claimed.proposalId, message });
        const [proposal, authorization] = yield* Effect.all([getActionProposal(claimed.proposalId), getActionAuthorization(claimed.authorizationId)], {
          concurrency: "unbounded",
        });
        if (!(proposal && authorization) || proposal.profileId !== claimed.profileId) {
          return yield* fail("Missing action proposal or authorization");
        }
        if (!isActionAuthorizedForExecution({ authorization, proposal, action: claimed.input, nowIso: input.nowIso })) {
          return yield* fail("Authorization is no longer eligible for execution");
        }
        if (!isProposalInputBoundToCandidate({ proposal, action: claimed.input })) {
          return yield* fail("Action input is not bound to its decision candidate");
        }
        const completedAt = new Date().toISOString();
        const succeed = (result: Record<string, unknown>, receipt: Parameters<typeof completeActionRun>[2], eventType: string) =>
          Effect.gen(function* () {
            yield* completeActionRun(claimed.id, result, receipt, completedAt);
            yield* updateActionProposalStatus(claimed.proposalId, "completed", completedAt);
            yield* appendEvent(claimed.profileId, eventType, {
              actionRunId: claimed.id,
              proposalId: claimed.proposalId,
              ...result,
            });
            return { claimed: true, succeeded: true, failed: false };
          });

        if (claimed.input.operation === "telegram_message_send") {
          const telegramInput = claimed.input;
          const telegramConfig = yield* telegram.getEffectiveConfig(claimed.profileId);
          const configuredChannel = telegramInput.targetAlias
            ? telegramConfig.targets.find((target) => target.alias === telegramInput.targetAlias && target.enabled && target.targetType === "channel")
            : null;
          if (!(telegramConfig.enabled && configuredChannel) || telegramInput.targetId !== null) {
            return yield* fail("Telegram target is no longer an enabled configured channel");
          }
          const sendError = (error: unknown) => Effect.succeed({ ok: false as const, message: errorMessage(error) });
          const outcome = yield* telegram
            .sendMessage(claimed.profileId, {
              ...(telegramInput.targetAlias ? { targetAlias: telegramInput.targetAlias } : {}),
              ...(telegramInput.targetId ? { targetId: telegramInput.targetId } : {}),
              message: { type: "text", text: telegramInput.text },
            })
            .pipe(
              Effect.map((value) => ({ ok: true as const, value })),
              Effect.catchTags({ IntegrationError: sendError, IntegrationTimeoutError: sendError })
            );
          if (!outcome.ok) {
            return yield* fail(outcome.message);
          }
          const delivery = outcome.value;
          if (!(delivery.delivered && delivery.messageId)) {
            return yield* fail("Telegram did not return a message receipt");
          }
          const result = {
            operation: claimed.input.operation,
            platform: "telegram",
            targetAlias: delivery.target.targetAlias,
            targetId: delivery.target.targetId,
            messageId: delivery.messageId,
          };
          return yield* succeed(
            result,
            {
              kind: "telegram_send_message",
              status: "external_unconfirmed",
              confirmedAt: null,
              evidence: result,
            },
            "action_run.awaiting_confirmation"
          );
        }

        const commitment = yield* updateCommitmentStatus({
          profileId: claimed.profileId,
          commitmentId: claimed.input.commitmentId,
          expectedStatus: claimed.input.expectedStatus,
          nextStatus: claimed.input.nextStatus,
          updatedAt: completedAt,
        });
        if (!commitment) {
          return yield* fail("Commitment was missing or changed before the action ran");
        }
        const result = {
          operation: claimed.input.operation,
          commitmentId: commitment.id,
          previousStatus: claimed.input.expectedStatus,
          nextStatus: commitment.status,
        };
        return yield* succeed(
          result,
          {
            kind: "local_commitment_state_updated",
            status: "local_confirmed",
            confirmedAt: completedAt,
            evidence: {
              commitmentId: commitment.id,
              previousStatus: claimed.input.expectedStatus,
              nextStatus: commitment.status,
            },
          },
          "action_run.succeeded"
        );
      });

      const runSweep = Effect.fn("ActionRunWorker.runSweep")(function* (input?: ActionRunSweepInput) {
        const effectiveConfig = input?.config ?? config;
        const startedAt = input?.nowIso ?? new Date(yield* Clock.currentTimeMillis).toISOString();
        const workerId = `action-run-worker:${startedAt}`;
        const profiles = (yield* listActiveProfiles()).filter((profile) => input?.profileIds === undefined || input.profileIds.includes(profile.id));
        const profileResults = yield* Effect.forEach(
          profiles,
          (profile) =>
            Effect.gen(function* () {
              const actionRuns = yield* listClaimableActionRuns({
                nowIso: startedAt,
                profileId: profile.id,
                limit: effectiveConfig.limitPerProfile,
              });
              const results = yield* Effect.forEach(
                actionRuns,
                (actionRun) => executeClaimed({ nowIso: startedAt, actionRun, config: effectiveConfig, workerId }),
                { concurrency: 1 }
              );
              return {
                profileId: profile.id,
                claimableCount: actionRuns.length,
                succeededCount: results.filter((result) => result.succeeded).length,
                failedCount: results.filter((result) => result.failed).length,
              };
            }),
          { concurrency: "unbounded" }
        );
        return { startedAt, profileResults };
      });

      const withDatabase = <A, E>(effect: Effect.Effect<A, E, Database>) => effect.pipe(Effect.provideService(Database, database));
      const executeClaimedBound = (input: ActionRunExecutionInput) => withDatabase(executeClaimed(input));
      const runSweepBound = (input?: ActionRunSweepInput) => withDatabase(runSweep(input));
      const runLoop = config.enabled
        ? runWorkerLoop({ name: "action-run-worker", tickMs: config.tickMs, tick: runSweepBound({ config }).pipe(Effect.asVoid) })
        : Effect.logInfo("[buni/action-run-worker] disabled").pipe(Effect.asVoid);

      return ActionRunWorker.of({ executeClaimed: executeClaimedBound, runSweep: runSweepBound, runLoop });
    })
  );
}

export type { ActionRunExecutionInput, ActionRunExecutionResult, ActionRunSweepInput, ActionRunSweepResult, ActionRunWorkerShape };
