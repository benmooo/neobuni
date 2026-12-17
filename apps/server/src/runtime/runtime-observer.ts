import type { runtimeStageSchema } from "@neobuni/contracts";
import {
  abortRuntimeTurn,
  attachRuntimeTurnMessages,
  type ConflictError,
  completeRuntimeSpan,
  completeRuntimeTurn,
  createRuntimeSpan,
  createRuntimeTurn,
  type Database,
  type DbError,
  failRuntimeSpan,
  failRuntimeTurn,
  skipRuntimeSpan,
} from "@neobuni/db";
import { Effect } from "effect";

type RuntimeStage = typeof runtimeStageSchema.Type;

interface RuntimeSummary {
  hadToolFailures: boolean;
  hadToolRecall: boolean;
  memoryCount: number;
  memoryRecallStrategy: "pre_recall" | "tool_fallback" | "skip" | null;
  preRecallCount: number;
  primaryStance: string | null;
  protectiveLevel: number | null;
  requestMessageId: string | null;
  responseMessageId: string | null;
  toolCallCount: number;
}

interface RuntimeObserver {
  abortTurn: (error?: unknown) => Effect.Effect<void, DbError | ConflictError, Database>;
  completeSpan: (spanId: string, output?: Record<string, unknown> | null) => Effect.Effect<void, DbError | ConflictError, Database>;
  completeTurn: () => Effect.Effect<void, DbError | ConflictError, Database>;
  failSpan: (spanId: string, error?: unknown, output?: Record<string, unknown> | null) => Effect.Effect<void, DbError | ConflictError, Database>;
  failTurn: (errorCode: string, error?: unknown) => Effect.Effect<void, DbError | ConflictError, Database>;
  recordPreRecall: (strategy: "pre_recall" | "tool_fallback" | "skip") => void;
  recordToolCall: (input: { ok: boolean; toolName?: string }) => void;
  setRequestMessageId: (messageId: string) => Effect.Effect<void, DbError | ConflictError, Database>;
  setResponseMessageId: (messageId: string) => Effect.Effect<void, DbError | ConflictError, Database>;
  skipStage: (
    stage: RuntimeStage,
    payload?: Record<string, unknown> | null,
    output?: Record<string, unknown> | null
  ) => Effect.Effect<void, DbError | ConflictError, Database>;
  stage: (stage: RuntimeStage, payload: Record<string, unknown>, output: Record<string, unknown>) => Effect.Effect<void, DbError | ConflictError, Database>;
  startSpan: (stage: RuntimeStage, payload?: Record<string, unknown> | null) => Effect.Effect<{ id: string }, DbError | ConflictError, Database>;
  readonly turnId: string;
  updateSummary: (patch: Partial<RuntimeSummary>) => void;
}

const serializeError = (error: unknown): Record<string, unknown> => {
  if (error instanceof Error) {
    return { name: error.name, message: error.message, stack: error.stack };
  }
  if (typeof error === "object" && error !== null) {
    return error as Record<string, unknown>;
  }
  return { message: String(error) };
};

const createRuntimeObserver = Effect.fn("createRuntimeObserver")(function* (input: {
  profileId: string;
  conversationId?: string | null;
  providerKey: string;
  modelKey: string;
  executionSource?: "chat" | "task_run";
  taskRunId?: string | null;
}): Effect.fn.Return<RuntimeObserver, DbError | ConflictError, Database> {
  const turn = yield* createRuntimeTurn(input);
  let nextSeq = 0;
  const activeSpans = new Map<string, { id: string; seq: number }>();
  const summary: RuntimeSummary = {
    protectiveLevel: null,
    primaryStance: null,
    memoryCount: 0,
    memoryRecallStrategy: null,
    preRecallCount: 0,
    toolCallCount: 0,
    hadToolFailures: false,
    hadToolRecall: false,
    requestMessageId: null,
    responseMessageId: null,
  };

  const startSpan = Effect.fnUntraced(function* (stage: RuntimeStage, payload?: Record<string, unknown> | null) {
    const span = yield* createRuntimeSpan({
      turnId: turn.id,
      conversationId: input.conversationId ?? null,
      stage,
      seq: nextSeq++,
      payload,
    });
    activeSpans.set(span.id, { id: span.id, seq: span.seq });
    return { id: span.id };
  });
  const completeSpan = Effect.fnUntraced(function* (spanId: string, output?: Record<string, unknown> | null) {
    yield* completeRuntimeSpan(spanId, output);
    activeSpans.delete(spanId);
  });
  const failSpan = Effect.fnUntraced(function* (spanId: string, error?: unknown, output?: Record<string, unknown> | null) {
    yield* failRuntimeSpan(spanId, error ? serializeError(error) : null, output);
    activeSpans.delete(spanId);
  });
  const skipStage: RuntimeObserver["skipStage"] = Effect.fnUntraced(function* (stage, payload, output) {
    const span = yield* startSpan(stage, payload);
    yield* skipRuntimeSpan(span.id, output);
    activeSpans.delete(span.id);
  });
  const stage: RuntimeObserver["stage"] = Effect.fnUntraced(function* (name, payload, output) {
    const span = yield* startSpan(name, payload);
    yield* completeSpan(span.id, output);
  });

  const settleActiveSpans = Effect.fnUntraced(function* (status: "completed" | "failed" | "aborted", input?: { errorCode?: string; error?: unknown }) {
    const spans = [...activeSpans.values()].sort((a, b) => a.seq - b.seq);
    for (const span of spans) {
      if (!activeSpans.has(span.id)) {
        continue;
      }
      if (status === "failed") {
        yield* failSpan(span.id, {
          autoClosed: true,
          turnStatus: status,
          errorCode: input?.errorCode ?? "runtime_error",
          error: input?.error ? serializeError(input.error) : undefined,
        });
        continue;
      }
      yield* completeSpan(span.id, {
        autoClosed: true,
        turnStatus: status,
        ...(status === "aborted"
          ? {
              aborted: true,
              errorCode: input?.errorCode ?? "aborted",
              error: input?.error ? serializeError(input.error) : undefined,
            }
          : { reason: "turn_completed_cleanup" }),
      });
    }
  });

  const finalizeTurn = Effect.fnUntraced(function* (status: "completed" | "failed" | "aborted", input?: { errorCode?: string; error?: unknown }) {
    yield* settleActiveSpans(status, input);
    const { requestMessageId: _request, responseMessageId: _response, ...summaryOutput } = summary;
    const span = yield* startSpan("turn_finalize", {
      status,
      memoryRecallStrategy: summary.memoryRecallStrategy,
      preRecallCount: summary.preRecallCount,
      toolCallCount: summary.toolCallCount,
      hadToolFailures: summary.hadToolFailures,
      hadToolRecall: summary.hadToolRecall,
    });
    const output = { status, ...summaryOutput };
    const errorCode = input?.errorCode ?? "runtime_error";
    if (status === "completed") {
      yield* completeRuntimeTurn(turn.id, summary);
      yield* completeSpan(span.id, output);
      return;
    }
    if (status === "aborted") {
      const { protectiveLevel: _protectiveLevel, primaryStance: _primaryStance, memoryCount: _memoryCount, ...abortSummary } = summaryOutput;
      yield* abortRuntimeTurn(turn.id, {
        ...abortSummary,
        error: input?.error ? serializeError(input.error) : undefined,
      });
      yield* completeSpan(span.id, {
        ...output,
        errorCode: input?.errorCode ?? "aborted",
      });
      return;
    }
    yield* failRuntimeTurn(turn.id, {
      ...summary,
      errorCode,
      error: input?.error ? serializeError(input.error) : {},
    });
    yield* completeSpan(span.id, { ...output, errorCode });
  });

  const setMessageId = (field: "requestMessageId" | "responseMessageId") =>
    Effect.fnUntraced(function* (messageId: string) {
      summary[field] = messageId;
      yield* attachRuntimeTurnMessages(turn.id, { [field]: messageId });
    });

  return {
    turnId: turn.id,
    startSpan,
    completeSpan,
    failSpan,
    skipStage,
    stage,
    updateSummary: (patch) => Object.assign(summary, patch),
    recordPreRecall: (strategy) => {
      summary.memoryRecallStrategy = strategy;
      if (strategy === "pre_recall") {
        summary.preRecallCount += 1;
      }
    },
    recordToolCall: ({ ok, toolName }) => {
      summary.toolCallCount += 1;
      summary.hadToolFailures = summary.hadToolFailures || !ok;
      summary.hadToolRecall = summary.hadToolRecall || toolName === "recall_memory";
    },
    setRequestMessageId: setMessageId("requestMessageId"),
    setResponseMessageId: setMessageId("responseMessageId"),
    completeTurn: () => finalizeTurn("completed"),
    abortTurn: (error) => finalizeTurn("aborted", { errorCode: "aborted", error }),
    failTurn: (errorCode, error) => finalizeTurn("failed", { errorCode, error }),
  };
});

export type { RuntimeObserver, RuntimeSummary };
export { createRuntimeObserver, serializeError };
