import { type SurfacePolicy, TaskRunTimeoutError } from "@neobuni/contracts";
import {
  appendEvent,
  attachTaskRunRuntimeTurn,
  claimTaskRun,
  completeTaskRun,
  Database,
  type DbFailure,
  failTaskRun,
  listActiveProfiles,
  listClaimableTaskRuns,
  startTaskRun,
} from "@neobuni/db";
import { Clock, Context, Duration, Effect, Layer, Ref } from "effect";

import { AppConfig, type TaskRunWorkerConfig } from "../config";
import { EffectRunner } from "../effect/runner";
import { runWorkerLoop } from "../effect/worker-loop";
import { ProviderService } from "../providers/ProviderService";
import { runHeadlessTaskTurn } from "../runtime/run-headless-task-turn";
import { getSurfacePolicy } from "../runtime/surface-policy";

interface TaskRunExecutionResult {
  claimed: boolean;
  failed: boolean;
  succeeded: boolean;
}
interface TaskRunExecutionInput {
  config?: TaskRunWorkerConfig;
  nowIso: string;
  taskRun: Effect.Success<ReturnType<typeof listClaimableTaskRuns>>[number];
  workerId: string;
}
interface TaskRunWorkerProfileResult {
  claimableCount: number;
  failedCount: number;
  profileId: string;
  succeededCount: number;
}
interface TaskRunWorkerSweepResult {
  profileResults: TaskRunWorkerProfileResult[];
  startedAt: string;
}
interface TaskRunSweepInput {
  config?: TaskRunWorkerConfig;
  nowIso?: string;
  profileIds?: readonly string[];
}
interface HeadlessTaskTurnResult {
  assistantText: string;
  providerOutcome: string;
  runtimeTurnId: string;
  transcript: Record<string, unknown> | null;
}
interface HeadlessTaskTurnInput {
  conversationId?: string | null;
  maxSteps?: number | null;
  onTurnCreated?: (turnId: string) => Effect.Effect<void, unknown>;
  profileId: string;
  prompt: string;
  surfacePolicy?: SurfacePolicy | null;
  taskRunId: string;
  timeoutMs: number;
  toolAllowlist: string[] | null;
}
interface HeadlessTaskTurnRunnerShape {
  readonly run: (input: HeadlessTaskTurnInput) => Effect.Effect<HeadlessTaskTurnResult, unknown>;
}
interface TaskRunWorkerShape {
  readonly executeClaimed: (input: TaskRunExecutionInput) => Effect.Effect<TaskRunExecutionResult, DbFailure>;
  readonly runLoop: Effect.Effect<void>;
  readonly runSweep: (input?: TaskRunSweepInput) => Effect.Effect<TaskRunWorkerSweepResult, DbFailure>;
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
const readStringArray = (value: unknown): string[] | null =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0) : null;
const readNullableNumber = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const readConversationId = (taskRun: { inputSnapshot: Record<string, unknown> | null }) => {
  const deliveryIntent = asRecord(taskRun.inputSnapshot?.deliveryIntent);
  if (typeof deliveryIntent?.conversationId === "string") {
    return deliveryIntent.conversationId;
  }
  const metadata = asRecord(taskRun.inputSnapshot?.metadata);
  return typeof metadata?.conversationId === "string" ? metadata.conversationId : null;
};
const hasChannelTarget = (taskRun: { inputSnapshot: Record<string, unknown> | null }) =>
  asRecord(asRecord(taskRun.inputSnapshot?.deliveryIntent)?.channelTarget) !== null;
const describeError = (error: unknown) =>
  error instanceof Error ? error.message : typeof error === "object" && error !== null && "message" in error ? String(error.message) : String(error);

export class HeadlessTaskTurnRunner extends Context.Service<HeadlessTaskTurnRunner, HeadlessTaskTurnRunnerShape>()("@neobuni/server/HeadlessTaskTurnRunner") {
  static readonly layer: Layer.Layer<HeadlessTaskTurnRunner, never, Database | EffectRunner | ProviderService> = Layer.effect(
    HeadlessTaskTurnRunner,
    Effect.gen(function* () {
      const database = yield* Database;
      const runtime = yield* EffectRunner;
      const provider = yield* ProviderService;
      return HeadlessTaskTurnRunner.of({
        run: (input) =>
          runHeadlessTaskTurn(input).pipe(
            Effect.provideService(Database, database),
            Effect.provideService(EffectRunner, runtime),
            Effect.provideService(ProviderService, provider)
          ),
      });
    })
  );
}

export class TaskRunWorker extends Context.Service<TaskRunWorker, TaskRunWorkerShape>()("@neobuni/server/TaskRunWorker") {
  static readonly layer: Layer.Layer<TaskRunWorker, never, AppConfig | Database | HeadlessTaskTurnRunner> = Layer.effect(
    TaskRunWorker,
    Effect.gen(function* () {
      const database = yield* Database;
      const runner = yield* HeadlessTaskTurnRunner;
      const config = (yield* AppConfig).workers.taskRun;

      const executeClaimed = Effect.fn("TaskRunWorker.executeClaimed")(function* (input: TaskRunExecutionInput) {
        const effectiveConfig = input.config ?? config;
        const claimed = yield* claimTaskRun({
          taskRunId: input.taskRun.id,
          nowIso: input.nowIso,
          leaseOwner: input.workerId,
          leaseExpiresAt: new Date(Date.parse(input.nowIso) + effectiveConfig.leaseMs).toISOString(),
        });
        if (!claimed) {
          return { claimed: false, succeeded: false, failed: false };
        }
        yield* startTaskRun(claimed.id, { nowIso: input.nowIso });
        yield* appendEvent(claimed.profileId, "task_run.started", {
          taskRunId: claimed.id,
          scheduleId: claimed.scheduleId,
          scheduledFor: claimed.scheduledFor,
        });

        const runClaimedTurn = Effect.gen(function* () {
          const toolPolicy = asRecord(claimed.toolPolicySnapshot);
          const timeoutMs = readNullableNumber(toolPolicy?.timeoutMs) ?? effectiveConfig.timeoutMs;
          const result = yield* runner
            .run({
              profileId: claimed.profileId,
              taskRunId: claimed.id,
              prompt: claimed.promptSnapshot,
              toolAllowlist: readStringArray(toolPolicy?.toolAllowlist),
              timeoutMs,
              maxSteps: readNullableNumber(toolPolicy?.maxSteps),
              conversationId: readConversationId(claimed),
              surfacePolicy: hasChannelTarget(claimed) ? getSurfacePolicy("task_run_public_safe") : getSurfacePolicy("task_run_private"),
              onTurnCreated: (turnId) => attachTaskRunRuntimeTurn(claimed.id, turnId).pipe(Effect.asVoid, Effect.provideService(Database, database)),
            })
            .pipe(
              Effect.timeoutOrElse({
                duration: Duration.millis(timeoutMs),
                orElse: () =>
                  Effect.fail(
                    new TaskRunTimeoutError({
                      taskRunId: claimed.id,
                      message: `Headless task turn timed out after ${timeoutMs}ms`,
                      timeoutMs,
                    })
                  ),
              })
            );
          const completedAt = new Date(yield* Clock.currentTimeMillis).toISOString();
          yield* completeTaskRun(claimed.id, {
            nowIso: completedAt,
            runtimeTurnId: result.runtimeTurnId,
            result: { assistantText: result.assistantText, providerOutcome: result.providerOutcome, transcript: result.transcript },
          });
          yield* appendEvent(claimed.profileId, "task_run.succeeded", {
            taskRunId: claimed.id,
            scheduleId: claimed.scheduleId,
            runtimeTurnId: result.runtimeTurnId,
            providerOutcome: result.providerOutcome,
          });
          return { claimed: true, succeeded: true, failed: false };
        });

        return yield* Effect.catch(runClaimedTurn, (error) =>
          Effect.gen(function* () {
            const message = describeError(error);
            const failedAt = new Date(yield* Clock.currentTimeMillis).toISOString();
            yield* failTaskRun(claimed.id, {
              nowIso: failedAt,
              error: { message },
              nextRetryAt: new Date(Date.parse(failedAt) + effectiveConfig.retryDelayMs).toISOString(),
            });
            yield* appendEvent(claimed.profileId, "task_run.failed", {
              taskRunId: claimed.id,
              scheduleId: claimed.scheduleId,
              error: message,
            });
            return { claimed: true, succeeded: false, failed: true };
          })
        );
      });

      const runSweep = Effect.fn("TaskRunWorker.runSweep")(function* (input?: TaskRunSweepInput) {
        const effectiveConfig = input?.config ?? config;
        const startedAt = input?.nowIso ?? new Date(yield* Clock.currentTimeMillis).toISOString();
        const workerId = `task-run-worker:${startedAt}`;
        const profiles = (yield* listActiveProfiles()).filter((profile) => input?.profileIds === undefined || input.profileIds.includes(profile.id));
        const profileResults = yield* Effect.forEach(
          profiles,
          (profile) =>
            Effect.gen(function* () {
              const claimableTaskRuns = yield* listClaimableTaskRuns({
                nowIso: startedAt,
                profileId: profile.id,
                limit: effectiveConfig.limitPerProfile,
              });
              let succeededCount = 0;
              let failedCount = 0;
              for (const taskRun of claimableTaskRuns) {
                const result = yield* executeClaimed({ nowIso: startedAt, taskRun, config: effectiveConfig, workerId });
                if (result.succeeded) {
                  succeededCount += 1;
                }
                if (result.failed) {
                  failedCount += 1;
                }
              }
              return { profileId: profile.id, claimableCount: claimableTaskRuns.length, succeededCount, failedCount };
            }),
          { concurrency: 1 }
        );
        return { startedAt, profileResults };
      });

      const runTick = Effect.fnUntraced(function* (trigger: "startup" | "interval", effectiveConfig: TaskRunWorkerConfig) {
        const result = yield* runSweep({ config: effectiveConfig });
        const totals = result.profileResults.reduce(
          (sum, profile) => ({
            claimable: sum.claimable + profile.claimableCount,
            succeeded: sum.succeeded + profile.succeededCount,
            failed: sum.failed + profile.failedCount,
          }),
          { claimable: 0, succeeded: 0, failed: 0 }
        );
        if (totals.claimable > 0 || totals.succeeded > 0 || totals.failed > 0 || trigger === "startup") {
          yield* Effect.logInfo(
            `[buni/task-run-worker] ${trigger} sweep: profiles=${result.profileResults.length} claimable=${totals.claimable} succeeded=${totals.succeeded} failed=${totals.failed}`
          );
        }
      });

      const withDatabase = <A, E>(effect: Effect.Effect<A, E, Database>) => effect.pipe(Effect.provideService(Database, database));
      const executeClaimedBound = (input: TaskRunExecutionInput) => withDatabase(executeClaimed(input));
      const runSweepBound = (input?: TaskRunSweepInput) => withDatabase(runSweep(input));
      const runLoop = config.enabled
        ? Effect.gen(function* () {
            const first = yield* Ref.make(true);
            yield* runWorkerLoop({
              name: "task-run-worker",
              tickMs: config.tickMs,
              tick: withDatabase(
                Effect.gen(function* () {
                  const startup = yield* Ref.getAndSet(first, false);
                  yield* runTick(startup ? "startup" : "interval", config);
                })
              ),
            });
          })
        : Effect.logInfo("[buni/task-run-worker] disabled").pipe(Effect.asVoid);

      return TaskRunWorker.of({ executeClaimed: executeClaimedBound, runSweep: runSweepBound, runLoop });
    })
  );
}

export type {
  HeadlessTaskTurnInput,
  HeadlessTaskTurnResult,
  HeadlessTaskTurnRunnerShape,
  TaskRunExecutionInput,
  TaskRunExecutionResult,
  TaskRunSweepInput,
  TaskRunWorkerProfileResult,
  TaskRunWorkerShape,
  TaskRunWorkerSweepResult,
};
