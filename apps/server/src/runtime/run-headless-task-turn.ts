import { AdapterError, type PersistedMessage, ProviderError, type ProviderPromptPacket, type SurfacePolicy, TaskRunTimeoutError } from "@neobuni/contracts";
import { compilePromptPacket } from "@neobuni/core";
import { getAgentConfig, getProfile, getProviderConfig } from "@neobuni/db";
import { Cause, Duration, Effect } from "effect";

import { EffectRunner } from "../effect/runner";
import { createExecutionTools } from "../tools";
import { buildProviderRequestInput, previewText } from "./compile-provider-request";
import { runAgentTurn } from "./run-agent-turn";
import { createRuntimeObserver } from "./runtime-observer";
import { filterToolNamesForSurfacePolicy, getSurfacePolicy } from "./surface-policy";

interface HeadlessTaskTurnResult {
  assistantText: string;
  providerOutcome: string;
  runtimeTurnId: string;
  transcript: Record<string, unknown> | null;
}

type TurnCreatedCallback = (turnId: string) => Effect.Effect<void, unknown> | Promise<void> | void;

const buildHeadlessPromptPacket = (input: { aiName: string; userName: string; userPersona: string; surfacePolicy: SurfacePolicy }): ProviderPromptPacket => {
  const lines = [
    input.userPersona,
    "Execution mode: detached scheduled task runner.",
    "You are executing a background task automatically.",
    "Use available tools to complete the task directly.",
    "Do not ask follow-up questions unless the task is impossible with the current tools and context.",
    "If the task requires sending a result to chat or Feishu, call the delivery tool yourself.",
    "Be precise and truthful about what tools actually did.",
    input.surfacePolicy.responseVisibility === "group" ? "Response visibility: group-safe public surface." : null,
  ].filter((line): line is string => line !== null && line.trim().length > 0);
  return compilePromptPacket({
    aiName: input.aiName,
    userName: input.userName,
    userPersona: lines.join("\n"),
  });
};

const buildTaskPromptMessage = (input: { taskRunId: string; prompt: string; nowIso: string }): PersistedMessage => ({
  id: `${input.taskRunId}:prompt`,
  role: "user",
  content: input.prompt,
  metadata: { source: "task_run" },
  createdAt: input.nowIso,
});

const runHeadlessTaskTurn = Effect.fn("runHeadlessTaskTurn")(
  function* (input: {
    profileId: string;
    taskRunId: string;
    prompt: string;
    toolAllowlist: string[] | null;
    timeoutMs: number;
    maxSteps?: number | null;
    clientTimezone?: string | null;
    conversationId?: string | null;
    surfacePolicy?: SurfacePolicy | null;
    onTurnCreated?: TurnCreatedCallback;
  }) {
    const effectiveSurfacePolicy = input.surfacePolicy ?? getSurfacePolicy("task_run_private");
    const [agentConfig, profile, providerConfig] = yield* Effect.all(
      [getAgentConfig(input.profileId), getProfile(input.profileId), getProviderConfig(input.profileId)],
      { concurrency: "unbounded" }
    );
    const runtime = yield* EffectRunner;
    const abortController = new AbortController();
    const observer = yield* createRuntimeObserver({
      profileId: input.profileId,
      conversationId: input.conversationId ?? null,
      providerKey: providerConfig.provider,
      modelKey: providerConfig.model,
      executionSource: "task_run",
      taskRunId: input.taskRunId,
    });
    let turnSettled = false;

    const runTurn = Effect.gen(function* () {
      const created = input.onTurnCreated?.(observer.turnId);
      if (Effect.isEffect(created)) {
        yield* created;
      } else if (created) {
        yield* Effect.tryPromise({
          try: () => created,
          catch: (cause) => new AdapterError({ operation: "runHeadlessTaskTurn.onTurnCreated", message: "Failed to attach task run runtime turn", cause }),
        });
      }
      const promptPacket = buildHeadlessPromptPacket({
        aiName: agentConfig.aiName,
        userName: agentConfig.userName,
        userPersona: agentConfig.userPersona,
        surfacePolicy: effectiveSurfacePolicy,
      });
      const nowIso = new Date().toISOString();
      const persistedMessages = [
        buildTaskPromptMessage({
          taskRunId: input.taskRunId,
          prompt: input.prompt,
          nowIso,
        }),
      ];
      const executionTools = createExecutionTools({
        profileId: input.profileId,
        conversationId: input.conversationId ?? null,
        turnId: observer.turnId,
        clientTimezone: input.clientTimezone ?? null,
        profileTimezone: profile?.timezone ?? null,
        defaultTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        referenceNow: nowIso,
        embeddingConfig: null,
        abortSignal: abortController.signal,
        runtime,
      });
      const allowed = new Set(filterToolNamesForSurfacePolicy(input.toolAllowlist ?? executionTools.map((tool) => tool.name), effectiveSurfacePolicy));
      const tools = allowed.size === 0 ? executionTools : executionTools.filter((tool) => allowed.has(tool.name));
      yield* observer.stage(
        "request_received",
        {
          taskRunId: input.taskRunId,
          inputPreview: previewText(input.prompt),
          executionSource: "task_run",
        },
        { accepted: true }
      );
      yield* observer.stage(
        "prompt_compile",
        { taskRunId: input.taskRunId, toolCount: tools.length },
        {
          systemPromptLength: promptPacket.systemPrompt.length,
          promptSectionCount: promptPacket.sections.length,
          toolNames: tools.map((tool) => tool.name),
        }
      );
      const result = yield* runAgentTurn({
        observer,
        abortController,
        providerConfig,
        conversationId: input.conversationId ?? null,
        threadId: input.taskRunId,
        promptPacket,
        persistedMessages,
        tools,
        providerRequestInput: buildProviderRequestInput({
          providerKey: providerConfig.provider,
          modelKey: providerConfig.model,
          persistedMessages,
          promptPacket,
          toolNames: tools.map((tool) => tool.name),
        }),
        initialPersistedMessageCount: persistedMessages.length,
      });
      const resolution = result.providerTurnResolution;
      if (resolution.status === "aborted") {
        turnSettled = true;
        yield* observer.abortTurn(resolution.error);
        return yield* Effect.fail(
          resolution.error instanceof Error
            ? resolution.error
            : new ProviderError({ provider: providerConfig.provider, operation: "runHeadlessTaskTurn", message: resolution.errorCode, retryable: false })
        );
      }
      if (resolution.status === "failed") {
        turnSettled = true;
        yield* observer.failTurn(resolution.errorCode, resolution.error);
        return yield* Effect.fail(
          resolution.error instanceof Error
            ? resolution.error
            : new ProviderError({ provider: providerConfig.provider, operation: "runHeadlessTaskTurn", message: resolution.errorCode, retryable: false })
        );
      }
      turnSettled = true;
      yield* observer.completeTurn();
      return {
        runtimeTurnId: observer.turnId,
        assistantText: result.assistantText,
        providerOutcome: resolution.providerOutcome,
        transcript: result.transcript as Record<string, unknown> | null,
      };
    });

    const handled = runTurn.pipe(
      Effect.catchCause((cause) =>
        Effect.gen(function* () {
          if (!turnSettled) {
            turnSettled = true;
            const error = Cause.squash(cause);
            if (abortController.signal.aborted) {
              yield* observer.abortTurn(error);
            } else {
              yield* observer.failTurn("task_run_failed", error);
            }
          }
          return yield* Effect.failCause(cause);
        })
      )
    );

    return yield* Effect.scoped(
      Effect.gen(function* () {
        yield* Effect.forkScoped(
          Effect.sleep(Duration.millis(input.timeoutMs)).pipe(
            Effect.andThen(
              Effect.sync(() =>
                abortController.abort(
                  new TaskRunTimeoutError({
                    taskRunId: input.taskRunId,
                    message: `Headless task turn timed out after ${input.timeoutMs}ms`,
                    timeoutMs: input.timeoutMs,
                  })
                )
              )
            )
          )
        );
        return yield* handled;
      })
    );
  },
  Effect.annotateLogs({ runtime: "runHeadlessTaskTurn" })
);

export type { HeadlessTaskTurnResult, TurnCreatedCallback };
export { runHeadlessTaskTurn };
