import {
  normalizePersistedMessages,
  type PersistedMessage,
  type ProviderPromptPacket,
  ProviderStreamTimeoutError,
  serializeTranscriptEnvelope,
} from "@neobuni/contracts";
import { chat, type ModelMessage, type StreamChunk, type Tool } from "@tanstack/ai";
import { Effect, Stream } from "effect";

import { EffectRunner } from "../effect/runner";
import { type ProviderConfig, ProviderService } from "../providers/ProviderService";
import {
  createProviderStreamEvidence,
  type ProviderStreamEvidence,
  type ProviderTurnResolution,
  resolveTurnFromProviderOutcome,
} from "../providers/provider-stream-outcome";
import { createRuntimeMiddleware } from "./create-runtime-middleware";
import type { RuntimeObserver } from "./runtime-observer";

interface RunAgentTurnInput {
  abortController: AbortController;
  conversationId?: string | null;
  idleTimeoutMs?: number;
  initialPersistedMessageCount: number;
  observer: RuntimeObserver;
  onChunk?: (chunk: StreamChunk) => Effect.Effect<void> | void;
  persistedMessages: PersistedMessage[];
  promptPacket: ProviderPromptPacket;
  providerConfig: ProviderConfig;
  providerRequestInput: Record<string, unknown>;
  threadId?: string | null;
  tools: Tool[];
}

interface RunAgentTurnResult {
  assistantText: string;
  providerTurnMessages: readonly ModelMessage[];
  providerTurnResolution: ProviderTurnResolution;
  transcript: ReturnType<typeof serializeTranscriptEnvelope>;
}

const appendFinalAssistantText = (messages: readonly ModelMessage[], assistantText: string): readonly ModelMessage[] => {
  const finalText = assistantText.trim().length > 0 ? assistantText : null;
  if (finalText === null) {
    return messages;
  }
  const last = messages.at(-1);
  if (last?.role === "assistant" && typeof last.content === "string" && last.content === finalText) {
    return messages;
  }
  return [...messages, { role: "assistant", content: finalText } satisfies ModelMessage];
};

const runAgentTurn = Effect.fn("runAgentTurn")(
  function* (input: RunAgentTurnInput) {
    const providers = yield* ProviderService;
    const runtime = yield* EffectRunner;
    const threadId = input.threadId ?? input.conversationId ?? crypto.randomUUID();
    const adapter = yield* providers.createTextAdapter(input.providerConfig, {
      sessionId: threadId,
    });
    let evidence: ProviderStreamEvidence = createProviderStreamEvidence();
    let providerTurnMessages: readonly ModelMessage[] = [];
    let assistantText = "";
    const stream = Stream.fromAsyncIterable(
      chat({
        adapter,
        abortController: input.abortController,
        threadId,
        messages: normalizePersistedMessages(input.persistedMessages),
        systemPrompts: [input.promptPacket.systemPrompt],
        tools: input.tools,
        middleware: createRuntimeMiddleware({
          observer: input.observer,
          runtime,
          providerRequestInput: input.providerRequestInput,
          initialPersistedMessageCount: input.initialPersistedMessageCount,
          getAbortReason: () => input.abortController.signal.reason,
          getProviderStreamEvidence: () => evidence,
          setProviderStreamEvidence: (next) => {
            evidence = next;
          },
          setProviderTurnMessages: (next) => {
            providerTurnMessages = next;
          },
        }),
      }),
      (cause) => cause
    );
    const idleTimeoutMs = input.idleTimeoutMs;
    const timedStream =
      idleTimeoutMs !== undefined && idleTimeoutMs > 0
        ? stream.pipe(
            Stream.timeoutOrElse({
              duration: idleTimeoutMs,
              orElse: () =>
                Stream.fromEffect(
                  Effect.gen(function* () {
                    const error = new ProviderStreamTimeoutError({
                      message: `Provider stream was idle for ${idleTimeoutMs}ms`,
                      timeoutMs: idleTimeoutMs,
                    });
                    input.abortController.abort(error);
                    return yield* Effect.fail(error);
                  })
                ),
            })
          )
        : stream;
    yield* timedStream.pipe(
      Stream.runForEach((chunk) =>
        Effect.gen(function* () {
          if (chunk.type === "TEXT_MESSAGE_CONTENT" && chunk.delta) {
            assistantText += chunk.delta;
          }
          if (input.onChunk) {
            const next = input.onChunk(chunk);
            if (Effect.isEffect(next)) {
              yield* next;
            }
          }
        })
      )
    );
    const persistedProviderTurnMessages = appendFinalAssistantText(providerTurnMessages, assistantText);
    return {
      assistantText,
      providerTurnMessages: persistedProviderTurnMessages,
      providerTurnResolution: resolveTurnFromProviderOutcome({
        evidence,
        providerKey: input.providerConfig.provider,
        modelKey: input.providerConfig.model,
      }),
      transcript: serializeTranscriptEnvelope(persistedProviderTurnMessages),
    };
  },
  Effect.annotateLogs({ runtime: "runAgentTurn" })
);

export type { RunAgentTurnInput, RunAgentTurnResult };
export { ProviderStreamTimeoutError, runAgentTurn };
