import type { SurfacePolicy, WorkingMemory } from "@neobuni/contracts";
import { type RetrievedEvidence, runTurnKernel, summarizeSignalSet } from "@neobuni/core";
import { type Database, getDigestAnchor, getProviderConfig, listMessages } from "@neobuni/db";
import { type JSONSchema, mergeAgentTools, type StreamChunk } from "@tanstack/ai";
import { Cause, Effect, Exit, Option, Queue, Schema, Stream } from "effect";

import { runManualDigest } from "../digest/digest-pipeline";
import { getDigestThreshold } from "../digest/memory-provider-config";
import { EffectRunner } from "../effect/runner";
import type { OpenAICompatibleConfig, ProviderService } from "../providers/ProviderService";
import { createChatToolSet, createExecutionTools } from "../tools";
import { buildProviderRequestInput, previewText } from "./compile-provider-request";
import { loadTurnContext } from "./load-turn-context";
import { persistAssistantTurnMessage, persistUserTurnMessage } from "./persist-turn-result";
import { ProviderStreamTimeoutError, runAgentTurn } from "./run-agent-turn";
import { runRetrieval } from "./run-retrieval";
import { createRuntimeObserver } from "./runtime-observer";
import { filterToolNamesForSurfacePolicy, getSurfacePolicy } from "./surface-policy";
import { applySurfacePromptPolicy } from "./surface-prompt";

interface ChatTurnStreamInput {
  abortController: AbortController;
  clientTimezone: string | null;
  clientTools: Array<{
    name: string;
    description: string;
    parameters: JSONSchema;
  }>;
  conversationId: string;
  latestUserText: string;
  profileId: string;
  surfacePolicy?: SurfacePolicy | null;
  threadId: string;
}

const DEFAULT_IDLE_TIMEOUT_MS = 90_000;
const timeoutSchema = Schema.NumberFromString.pipe(Schema.check(Schema.isGreaterThan(0)));
const parsedTimeout = Schema.decodeUnknownOption(timeoutSchema)(process.env.NEOBUNI_PROVIDER_STREAM_IDLE_TIMEOUT_MS ?? "");
const providerStreamIdleTimeoutMs = Option.isSome(parsedTimeout) ? Math.floor(parsedTimeout.value) : DEFAULT_IDLE_TIMEOUT_MS;

const computeHash = (value: string) =>
  Effect.promise(async () => {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return [...new Uint8Array(digest)].map((part) => part.toString(16).padStart(2, "0")).join("");
  });

const autoDigestCheck = Effect.fnUntraced(function* (input: {
  profileId: string;
  conversationId: string;
  reasoningConfig: OpenAICompatibleConfig;
  embeddingConfig: OpenAICompatibleConfig;
  threshold: number;
}) {
  const anchor = yield* getDigestAnchor(input.profileId, input.conversationId);
  const allMessages = yield* listMessages(input.conversationId);
  const undigested = anchor ? allMessages.filter((message) => message.createdAt > anchor.lastMessageTs) : allMessages;
  if (undigested.length >= input.threshold) {
    yield* runManualDigest(input.profileId, input.conversationId, input.reasoningConfig, input.embeddingConfig);
  }
});

const countWorkingMemoryItems = (workingMemory: WorkingMemory | undefined) =>
  (workingMemory?.relationshipState.length ?? 0) +
  (workingMemory?.emotionalState.length ?? 0) +
  (workingMemory?.personalContext.length ?? 0) +
  (workingMemory?.activeTasks.length ?? 0) +
  (workingMemory?.worldFacts.length ?? 0);

const filterServerToolsBySurfacePolicy = <T extends { name: string }>(tools: readonly T[], policy: SurfacePolicy) => {
  const names = filterToolNamesForSurfacePolicy(
    tools.map((tool) => tool.name),
    policy
  );
  const allowed = new Set(policy.toolAllowlist === null ? names : names.filter((name) => policy.toolAllowlist?.includes(name)));
  return tools.filter((tool) => allowed.has(tool.name));
};

const createChatTurnStream = Effect.fn("createChatTurnStream")(
  function* (input: ChatTurnStreamInput) {
    const surfacePolicy = input.surfacePolicy ?? getSurfacePolicy("chat_private");
    const initialProviderConfig = yield* getProviderConfig(input.profileId);
    const observer = yield* createRuntimeObserver({
      profileId: input.profileId,
      conversationId: input.conversationId,
      providerKey: initialProviderConfig.provider,
      modelKey: initialProviderConfig.model,
    });
    let turnFinalized = false;

    const finalizeTurn = Effect.fnUntraced(function* (
      outcome: { status: "completed" } | { status: "aborted"; error?: unknown } | { status: "failed"; errorCode: string; error?: unknown }
    ) {
      if (turnFinalized) {
        return false;
      }
      turnFinalized = true;
      if (outcome.status === "completed") {
        yield* observer.completeTurn();
      } else if (outcome.status === "aborted") {
        yield* observer.abortTurn(outcome.error);
      } else {
        yield* observer.failTurn(outcome.errorCode, outcome.error);
      }
      return true;
    });

    yield* observer.stage(
      "request_received",
      {
        conversationId: input.conversationId,
        inputPreview: previewText(input.latestUserText),
      },
      { accepted: true }
    );

    const userSpan = yield* observer.startSpan("user_message_persist", {
      contentLength: input.latestUserText.length,
    });
    const userMessage = yield* persistUserTurnMessage({
      conversationId: input.conversationId,
      turnId: observer.turnId,
      latestUserText: input.latestUserText,
    });
    yield* observer.setRequestMessageId(userMessage.id);
    yield* observer.completeSpan(userSpan.id, {
      messageId: userMessage.id,
      createdAt: userMessage.createdAt,
    });

    const contextSpan = yield* observer.startSpan("turn_context_load", {
      conversationId: input.conversationId,
      profileId: input.profileId,
    });
    const loaded = yield* loadTurnContext({
      profileId: input.profileId,
      conversationId: input.conversationId,
      latestUserText: input.latestUserText,
      clientTimezone: input.clientTimezone,
      currentTurnId: observer.turnId,
      surfacePolicy,
    });
    const { turnContext, goalContext } = loaded;
    yield* observer.completeSpan(contextSpan.id, {
      recentUserTextCount: turnContext.recentUserTexts.length,
      unresolvedSliceCount: turnContext.unresolvedSlices.length,
      recentSliceCount: turnContext.recentSlices.length,
      scheduleContextCount: turnContext.signalContext.schedules.length,
      recentRuntimeTurnCount: turnContext.signalContext.recentRuntimeTurns.length,
      effectiveTimezone: turnContext.signalContext.environment.effectiveTimezone,
      hasPreviousRuntimeState: Boolean(turnContext.previousRuntimeState),
    });
    yield* observer.stage(
      "goal_context_load",
      { responseVisibility: surfacePolicy.responseVisibility },
      {
        activeGoalCount: goalContext.activeGoals.length,
        openCommitmentCount: goalContext.openCommitments.length,
        includedInPrompt: goalContext.activeGoals.length > 0 || goalContext.openCommitments.length > 0,
      }
    );

    const signals = turnContext.signals;
    const signalProfile = summarizeSignalSet(signals);
    yield* observer.stage(
      "signal_normalization",
      { latestUserTextLength: input.latestUserText.length },
      {
        textSignalCount: signals.textSignals.length,
        memorySignalCount: signals.memorySignals.length,
        scheduleSignalCount: signals.scheduleSignals.length,
        behavioralSignalCount: signals.behavioralSignals.length,
        environmentalSignalCount: signals.environmentalSignals.length,
        ...signalProfile,
      }
    );

    const retrieval = yield* runRetrieval({
      profileId: input.profileId,
      turnContext,
      allowMemoryRecall: surfacePolicy.allowMemoryRecall,
      embeddingConfig: loaded.embeddingConfig,
      observer,
    });
    const kernel = runTurnKernel({
      turnContext,
      soulConfig: loaded.soulConfig,
      agentConfig: loaded.agentConfig,
      retrievedEvidence: retrieval.retrievedEvidence as RetrievedEvidence,
      goalContext,
    });
    const temporalCount = retrieval.retrievedEvidence.temporalMemories.length;
    yield* observer.stage(
      "evidence_fusion",
      { stores: retrieval.retrievalPlan.stores },
      {
        temporalInputCount: kernel.temporalEvidence.length,
        graphInputCount: retrieval.retrievedEvidence.graphEvidence?.length ?? 0,
        knowledgeInputCount: retrieval.retrievedEvidence.knowledgeEvidence?.length ?? 0,
        fusedCount: kernel.fusedEvidence.length,
        returnedItems: kernel.fusedEvidence.map((item) => ({
          id: item.id,
          store: item.store,
          kind: item.kind,
          score: item.score,
          retrievalReason: item.retrievalReason,
          sourceTier: item.metadata.sourceTier ?? null,
        })),
      }
    );
    observer.updateSummary({ memoryCount: kernel.fusedEvidence.length });
    yield* observer.stage(
      "working_memory_build",
      { fusedCount: kernel.fusedEvidence.length },
      {
        focus: kernel.workingMemory.focus,
        relationshipStateCount: kernel.workingMemory.relationshipState.length,
        emotionalStateCount: kernel.workingMemory.emotionalState.length,
        personalContextCount: kernel.workingMemory.personalContext.length,
        activeTaskCount: kernel.workingMemory.activeTasks.length,
        worldFactCount: kernel.workingMemory.worldFacts.length,
        openLoopCount: kernel.workingMemory.openLoops.length,
        constraintCount: kernel.workingMemory.constraints.length,
        actionCandidateCount: kernel.workingMemory.actionCandidates.length,
        constraints: kernel.workingMemory.constraints,
        actionCandidates: kernel.workingMemory.actionCandidates,
        signalDrivers: kernel.expressionSignalDrivers,
      }
    );
    observer.updateSummary({
      protectiveLevel: kernel.soulRuntime.protectiveDecision.level ?? null,
      primaryStance: kernel.soulRuntime.stanceDecision.primary ?? null,
      memoryCount: kernel.fusedEvidence.length,
    });
    yield* observer.stage(
      "soul_decision",
      {
        latestUserText: previewText(input.latestUserText),
        recentUserTextCount: turnContext.recentUserTexts.length,
        memoryCount: temporalCount,
      },
      {
        appraisal: kernel.soulRuntime.appraisal,
        protectiveDecision: kernel.soulRuntime.protectiveDecision,
        effectiveDriveOrder: kernel.soulRuntime.effectiveDriveOrder,
        stanceDecision: kernel.soulRuntime.stanceDecision,
        signalDrivers: kernel.expressionSignalDrivers,
      }
    );
    yield* observer.stage(
      "response_spec_build",
      { stance: kernel.responseSpec.stance },
      {
        ...kernel.responseSpec,
        expressionContext: kernel.textExpressionContext,
        signalDrivers: kernel.expressionSignalDrivers,
        compiledExpressionSet: kernel.expressionSet,
        rendererState: kernel.rendererState,
      }
    );

    const promptPacket = applySurfacePromptPolicy({
      promptPacket: kernel.promptPacket,
      surfacePolicy,
    });
    const promptHash = yield* computeHash(promptPacket.systemPrompt);
    yield* observer.stage(
      "prompt_compile",
      { memoryCount: temporalCount, hasSoulRuntime: true },
      {
        promptHash,
        systemPromptLength: promptPacket.systemPrompt.length,
        promptSectionCount: promptPacket.sections.length,
        promptSections: promptPacket.sections.map((section, index) => ({
          index,
          key: section.key,
          title: section.title,
          bodyLength: section.body.length,
        })),
        compiledExpressionChannels: promptPacket.compiledExpression ? Object.keys(promptPacket.compiledExpression) : [],
        memoryCount: temporalCount,
        workingMemoryCount: countWorkingMemoryItems(kernel.workingMemory),
        hasSoulRuntime: true,
      }
    );

    if (surfacePolicy.allowMemoryWrite && loaded.reasoningConfig && loaded.embeddingConfig) {
      yield* Effect.forkDetach(
        autoDigestCheck({
          profileId: input.profileId,
          conversationId: input.conversationId,
          reasoningConfig: loaded.reasoningConfig,
          embeddingConfig: loaded.embeddingConfig,
          threshold: getDigestThreshold(loaded.memoryReasoning),
        }).pipe(Effect.catchCause((cause) => Effect.logWarning("Auto-digest check failed:", Cause.squash(cause))))
      );
    }

    const runtime = yield* EffectRunner;
    const toolContext = {
      profileId: input.profileId,
      conversationId: input.conversationId,
      turnId: observer.turnId,
      clientTimezone: input.clientTimezone,
      profileTimezone: loaded.profile?.timezone ?? null,
      defaultTimezone: loaded.defaultTimezone,
      referenceNow: loaded.referenceNow,
      embeddingConfig: loaded.embeddingConfig,
      abortSignal: input.abortController.signal,
      runtime,
    } as const;
    const serverTools = filterServerToolsBySurfacePolicy(
      surfacePolicy.allowMemoryRecall || surfacePolicy.allowMemoryWrite ? createChatToolSet(toolContext) : createExecutionTools(toolContext),
      surfacePolicy
    );
    const tools = [...mergeAgentTools(serverTools, input.clientTools)];
    const providerRequestInput = buildProviderRequestInput({
      providerKey: loaded.providerConfig.provider,
      modelKey: loaded.providerConfig.model,
      persistedMessages: loaded.persistedMessages,
      promptPacket,
      toolNames: tools.map((tool) => tool.name),
    });

    const runProviderTurn = (queue: Queue.Queue<StreamChunk, unknown | Cause.Done>) =>
      Effect.gen(function* () {
        if (input.abortController.signal.aborted) {
          yield* finalizeTurn({
            status: "aborted",
            error: input.abortController.signal.reason,
          });
          return;
        }
        const result = yield* runAgentTurn({
          observer,
          abortController: input.abortController,
          providerConfig: loaded.providerConfig,
          conversationId: input.conversationId,
          threadId: input.threadId,
          promptPacket,
          persistedMessages: loaded.persistedMessages,
          tools,
          providerRequestInput,
          initialPersistedMessageCount: loaded.persistedMessages.length,
          idleTimeoutMs: providerStreamIdleTimeoutMs,
          onChunk: (chunk) =>
            Effect.sync(() => {
              if (!turnFinalized) {
                Queue.offerUnsafe(queue, chunk);
              }
            }),
        }).pipe(
          Effect.catchCause((cause) => {
            const error = Cause.squash(cause);
            if (error instanceof ProviderStreamTimeoutError) {
              return finalizeTurn({
                status: "failed",
                errorCode: "provider_stream_timeout",
                error,
              }).pipe(
                Effect.tap(() =>
                  Effect.sync(() => {
                    if (!input.abortController.signal.aborted) {
                      input.abortController.abort(error);
                    }
                  })
                ),
                Effect.as(null)
              );
            }
            if (input.abortController.signal.aborted) {
              return finalizeTurn({ status: "aborted", error }).pipe(Effect.as(null));
            }
            return finalizeTurn({
              status: "failed",
              errorCode: "provider_stream_failed",
              error,
            }).pipe(Effect.andThen(Effect.failCause(cause)));
          })
        );
        if (result === null || turnFinalized) {
          return;
        }
        const resolution = result.providerTurnResolution;
        if (resolution.status === "aborted") {
          yield* finalizeTurn({ status: "aborted", error: resolution.error });
          return;
        }
        if (resolution.status === "failed") {
          yield* finalizeTurn({
            status: "failed",
            errorCode: resolution.errorCode,
            error: resolution.error,
          });
          return;
        }
        const providerOutcome = resolution.providerOutcome;
        const assistantText = result.assistantText;
        const persist = Effect.gen(function* () {
          if (assistantText.trim().length > 0) {
            const span = yield* observer.startSpan("assistant_message_persist", {
              contentLength: assistantText.length,
              providerOutcome,
            });
            const message = yield* persistAssistantTurnMessage({
              conversationId: input.conversationId,
              turnId: observer.turnId,
              assistantText,
              rendererState: kernel.rendererState,
              metadata: result.transcript ? { transcript: result.transcript } : {},
            });
            yield* observer.setResponseMessageId(message.id);
            yield* observer.completeSpan(span.id, {
              messageId: message.id,
              createdAt: message.createdAt,
              contentLength: assistantText.length,
              providerOutcome,
            });
          } else {
            yield* observer.skipStage(
              "assistant_message_persist",
              { contentLength: assistantText.length, providerOutcome },
              {
                reason: assistantText.length > 0 ? "blank_assistant_text" : "empty_assistant_text",
                providerOutcome,
              }
            );
          }
          yield* finalizeTurn({ status: "completed" });
        });
        yield* persist.pipe(
          Effect.catchCause((cause) => {
            const error = Cause.squash(cause);
            return finalizeTurn({
              status: "failed",
              errorCode: "assistant_persist_failed",
              error,
            }).pipe(Effect.andThen(Effect.failCause(cause)));
          })
        );
      });

    if (input.abortController.signal.aborted) {
      yield* finalizeTurn({
        status: "aborted",
        error: input.abortController.signal.reason,
      });
    }

    const stream = Stream.callback<StreamChunk, unknown, Database | ProviderService | EffectRunner>((queue) =>
      runProviderTurn(queue).pipe(
        Effect.onExit((exit) =>
          Effect.gen(function* () {
            if (!turnFinalized) {
              yield* finalizeTurn({
                status: "aborted",
                error: input.abortController.signal.reason ?? new Error("aborted"),
              });
            }
            if (Exit.isSuccess(exit)) {
              Queue.endUnsafe(queue);
            }
          })
        )
      )
    );
    return yield* Stream.toAsyncIterableEffect(stream);
  },
  Effect.annotateLogs({ runtime: "createChatTurnStream" })
);

export { createChatTurnStream };
