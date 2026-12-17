import type { EffectRuntime } from "@neobuni/api/context";
import type { ChatMiddleware, ModelMessage } from "@tanstack/ai";
import { Predicate } from "effect";

import {
  abortProviderStream,
  classifyProviderStreamOutcome,
  errorProviderStream,
  finishProviderStream,
  getProviderSpanStatus,
  type ProviderStreamEvidence,
  recordProviderTextContribution,
  recordProviderToolActivity,
  toProviderStreamOutput,
} from "../providers/provider-stream-outcome";
import { previewMaybeText } from "./compile-provider-request";
import { type RuntimeObserver, serializeError } from "./runtime-observer";

const parseToolArguments = (rawArgs: string | null | undefined): unknown => {
  const normalized = rawArgs?.trim() || "{}";
  try {
    const parsed = JSON.parse(normalized);
    return Predicate.isObject(parsed) ? parsed : {};
  } catch {
    return { raw: normalized, parseError: true };
  }
};

const readToolResultError = (result: unknown): string | null => (Predicate.isObject(result) && Predicate.isString(result.error) ? result.error : null);

const createRuntimeMiddleware = (input: {
  observer: RuntimeObserver;
  runtime: EffectRuntime;
  providerRequestInput: Record<string, unknown>;
  initialPersistedMessageCount: number;
  getAbortReason: () => unknown;
  getProviderStreamEvidence: () => ProviderStreamEvidence;
  setProviderStreamEvidence: (next: ProviderStreamEvidence) => void;
  setProviderTurnMessages: (next: readonly ModelMessage[]) => void;
}): ChatMiddleware[] => {
  const { observer, runtime } = input;
  const run = runtime.runPromise;
  let providerSpanId: string | null = null;
  const toolSpanIds = new Map<string, string>();
  const finalizedToolCallIds = new Set<string>();
  const recordToolActivity = () => input.setProviderStreamEvidence(recordProviderToolActivity(input.getProviderStreamEvidence()));

  const middleware: ChatMiddleware = {
    name: "runtime-observer",
    onStart: async () => {
      const span = await run(observer.startSpan("provider_stream", { ...input.providerRequestInput }));
      providerSpanId = span.id;
    },
    onChunk: async (_, chunk) => {
      if (chunk.type === "TEXT_MESSAGE_CONTENT" && chunk.delta) {
        input.setProviderStreamEvidence(
          recordProviderTextContribution(input.getProviderStreamEvidence(), {
            delta: chunk.delta,
            timestampIso: new Date(chunk.timestamp ?? Date.now()).toISOString(),
          })
        );
      }
      return chunk;
    },
    onBeforeToolCall: async (_, hookCtx) => {
      recordToolActivity();
      const span = await run(
        observer.startSpan("tool_call", {
          toolName: hookCtx.toolName,
          toolCallId: hookCtx.toolCallId,
          args: hookCtx.args,
        })
      );
      toolSpanIds.set(hookCtx.toolCallId, span.id);
    },
    onAfterToolCall: async (_, info) => {
      observer.recordToolCall({ ok: info.ok, toolName: info.toolName });
      finalizedToolCallIds.add(info.toolCallId);
      const spanId = toolSpanIds.get(info.toolCallId);
      if (!spanId) {
        return;
      }
      const payload = {
        toolName: info.toolName,
        toolCallId: info.toolCallId,
        durationMs: info.duration,
      };
      if (info.ok) {
        await run(observer.completeSpan(spanId, { ...payload, result: info.result }));
      } else {
        await run(
          observer.failSpan(spanId, {
            ...payload,
            error: serializeError(info.error),
          })
        );
      }
      toolSpanIds.delete(info.toolCallId);
    },
    onToolPhaseComplete: async (_, info) => {
      await Promise.all(
        info.needsClientExecution.map(async (item) => {
          recordToolActivity();
          observer.recordToolCall({ ok: true, toolName: item.toolName });
          finalizedToolCallIds.add(item.toolCallId);
          const payload = {
            toolName: item.toolName,
            toolCallId: item.toolCallId,
            args: item.input,
            execution: "client",
          };
          const span = await run(observer.startSpan("tool_call", payload));
          await run(
            observer.completeSpan(span.id, {
              toolName: item.toolName,
              toolCallId: item.toolCallId,
              execution: "client",
              status: "delegated_to_client",
            })
          );
        })
      );
      await Promise.all(
        info.results
          .filter((item) => !finalizedToolCallIds.has(item.toolCallId))
          .map(async (item) => {
            finalizedToolCallIds.add(item.toolCallId);
            recordToolActivity();
            const toolCall = info.toolCalls.find((candidate) => candidate.id === item.toolCallId);
            const rawArgs = toolCall?.function.arguments ?? null;
            const args = parseToolArguments(rawArgs);
            const errorMessage = readToolResultError(item.result);
            observer.recordToolCall({
              ok: !errorMessage,
              toolName: item.toolName,
            });
            const span = await run(
              observer.startSpan("tool_call", {
                toolName: item.toolName,
                toolCallId: item.toolCallId,
                rawArgs,
                args,
                execution: "server_pre_execution",
              })
            );
            const output = {
              toolName: item.toolName,
              toolCallId: item.toolCallId,
              rawArgs,
              args,
              result: item.result,
              durationMs: item.duration ?? 0,
              execution: "server_pre_execution",
            };
            if (errorMessage) {
              await run(
                observer.failSpan(
                  span.id,
                  {
                    toolName: item.toolName,
                    toolCallId: item.toolCallId,
                    message: errorMessage,
                    stage: "input_validation",
                  },
                  output
                )
              );
              return;
            }
            await run(observer.completeSpan(span.id, output));
          })
      );
    },
    onFinish: async (ctx, info) => {
      input.setProviderTurnMessages(ctx.messages.slice(input.initialPersistedMessageCount));
      if (!providerSpanId) {
        return;
      }
      const evidence = finishProviderStream(input.getProviderStreamEvidence(), {
        finishReason: info.finishReason ?? null,
        durationMs: info.duration,
        contentLength: info.content.length,
        contentPreview: previewMaybeText(info.content, 1200),
        contentPreviewTruncated: info.content.length > 1200,
        usage: (info.usage ?? null) as Record<string, unknown> | null,
      });
      const outcome = classifyProviderStreamOutcome(evidence);
      input.setProviderStreamEvidence(evidence);
      const output = toProviderStreamOutput(evidence, outcome);
      if (getProviderSpanStatus(outcome) === "failed") {
        await run(
          observer.failSpan(providerSpanId, {
            ...output,
            error: evidence.error,
          })
        );
      } else {
        await run(observer.completeSpan(providerSpanId, output));
      }
    },
    onAbort: async (_, info) => {
      if (!providerSpanId) {
        return;
      }
      const evidence = abortProviderStream(input.getProviderStreamEvidence(), {
        durationMs: info.duration,
        reason: info.reason ?? input.getAbortReason(),
      });
      const outcome = classifyProviderStreamOutcome(evidence);
      input.setProviderStreamEvidence(evidence);
      await run(observer.completeSpan(providerSpanId, toProviderStreamOutput(evidence, outcome)));
    },
    onError: async (_, info) => {
      if (!providerSpanId) {
        return;
      }
      const serializedError = serializeError(info.error);
      const evidence = errorProviderStream(input.getProviderStreamEvidence(), {
        durationMs: info.duration,
        error: serializedError,
      });
      const outcome = classifyProviderStreamOutcome(evidence);
      input.setProviderStreamEvidence(evidence);
      await run(
        observer.failSpan(providerSpanId, {
          ...toProviderStreamOutput(evidence, outcome),
          error: serializedError,
        })
      );
    },
  };
  return [middleware];
};

export { createRuntimeMiddleware };
