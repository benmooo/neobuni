import type { ConflictError, DbError, ProviderError, ProviderRateLimitError, ProviderTimeoutError, TurnContext, ValidationError } from "@neobuni/contracts";
import { planTurnRetrieval, type RetrievedEvidence } from "@neobuni/core";
import type { Database } from "@neobuni/db";
import { Effect } from "effect";

import { recallGraphMemory } from "../memory/graph-memory-store";
import { recallKnowledge } from "../memory/knowledge-store";
import { recallMemories } from "../memory/temporal-memory-store";
import { type RuntimeObserver, serializeError } from "./runtime-observer";

const summarizeItems = (
  items?: ReadonlyArray<{
    id: string;
    kind: unknown;
    score: number;
    retrievalReason: unknown;
    provenance: unknown;
  }>
) =>
  (items ?? []).map(({ id, kind, score, retrievalReason, provenance }) => ({
    id,
    kind,
    score,
    retrievalReason,
    provenance,
  }));

const runRetrieval = Effect.fn("runRetrieval")(function* (input: {
  profileId: string;
  turnContext: TurnContext;
  allowMemoryRecall?: boolean;
  embeddingConfig: {
    apiKey: string;
    model: string;
    baseUrl?: string | undefined;
  } | null;
  observer: RuntimeObserver;
}) {
  const observer = input.observer;
  const allowMemoryRecall = input.allowMemoryRecall ?? true;
  const { retrievalSignals, retrievalPlan: heuristicRetrievalPlan } = planTurnRetrieval(input.turnContext);
  const retrievalPlan = heuristicRetrievalPlan;
  const temporalMode = retrievalPlan.activation.temporal.mode;
  const temporalStrategy = allowMemoryRecall
    ? temporalMode === "prefetch"
      ? "pre_recall"
      : temporalMode === "defer_to_tool"
        ? "tool_fallback"
        : "skip"
    : "skip";
  observer.recordPreRecall(temporalStrategy);

  type RetrievalError = ConflictError | DbError | ProviderError | ProviderRateLimitError | ProviderTimeoutError | ValidationError;

  const traced = <A, R, B>(
    stage: "temporal_recall" | "graph_recall" | "knowledge_recall",
    payload: Record<string, unknown>,
    query: unknown,
    effect: Effect.Effect<A, RetrievalError, R>,
    options: { complete: (value: A) => Record<string, unknown>; fallback: B }
  ): Effect.Effect<A | B, DbError | ConflictError, R | Database> =>
    Effect.gen(function* () {
      const span = yield* observer.startSpan(stage, payload);
      const onError = (error: RetrievalError) => observer.failSpan(span.id, { query, error: serializeError(error) }).pipe(Effect.as(options.fallback));
      return yield* effect.pipe(
        Effect.tap((value) => observer.completeSpan(span.id, options.complete(value))),
        Effect.catchTags({
          ConflictError: onError,
          DbError: onError,
          ProviderError: onError,
          ProviderRateLimitError: onError,
          ProviderTimeoutError: onError,
          ValidationError: onError,
        })
      );
    });

  yield* observer.stage(
    "retrieval_signals",
    {
      contentLength: input.turnContext.input.latestUserText.length,
      recentUserTextCount: input.turnContext.recentUserTexts.length,
    },
    {
      signals: retrievalSignals,
      temporalActivation: retrievalPlan.activation.temporal,
      heuristicTemporalActivation: heuristicRetrievalPlan.activation.temporal,
      temporalQuery: retrievalPlan.queries.temporal,
      toolFallbackAvailable: Boolean(input.embeddingConfig),
      allowMemoryRecall,
    }
  );
  yield* observer.stage("retrieval_plan", { temporalMode, storeCount: retrievalPlan.stores.length }, retrievalPlan);

  const temporalQuery = retrievalPlan.queries.temporal;
  const temporal = Effect.gen(function* () {
    if (!allowMemoryRecall) {
      yield* observer.skipStage("temporal_recall", { strategy: temporalStrategy, query: temporalQuery }, { reason: "surface_policy_disabled", memoryCount: 0 });
      return [];
    }
    if (input.embeddingConfig && temporalQuery && input.turnContext.input.latestUserText) {
      return yield* traced(
        "temporal_recall",
        { strategy: temporalStrategy, query: temporalQuery },
        temporalQuery,
        recallMemories({
          profileId: input.profileId,
          query: temporalQuery.query,
          queryKeywords: temporalQuery.keywords,
          embeddingConfig: input.embeddingConfig,
          limit: temporalQuery.limit,
        }),
        {
          complete: (memories) => ({
            query: temporalQuery,
            memoryCount: memories.length,
            memories: memories.map((memory) => ({
              id: memory.id,
              type: memory.type,
              contentPreview: memory.content.length <= 120 ? memory.content : `${memory.content.slice(0, 120)}...`,
              keywords: memory.keywords,
              similarity: memory.similarity ?? null,
              sourceTier: memory.sourceTier ?? null,
            })),
          }),
          fallback: [],
        }
      );
    }
    yield* observer.skipStage(
      "temporal_recall",
      { strategy: temporalStrategy, query: temporalQuery },
      {
        reason: input.embeddingConfig ? (temporalMode === "defer_to_tool" ? "deferred_to_tool" : "activation_skipped") : "missing_memory_embedding_provider",
        memoryCount: 0,
      }
    );
    return [];
  });

  const graphQuery = retrievalPlan.queries.graph;
  const graph = Effect.gen(function* () {
    if (!allowMemoryRecall) {
      yield* observer.skipStage("graph_recall", { query: graphQuery }, { reason: "surface_policy_disabled", returnedItemCount: 0 });
      return;
    }
    if (graphQuery) {
      const result = yield* traced("graph_recall", { query: graphQuery }, graphQuery, recallGraphMemory({ profileId: input.profileId, plan: retrievalPlan }), {
        complete: (value) => ({
          seedNodeCount: value?.stats.seedNodeCount ?? 0,
          traversedEdgeCount: value?.stats.traversedEdgeCount ?? 0,
          returnedItemCount: value?.stats.returnedItemCount ?? 0,
          returnedItems: summarizeItems(value?.items),
        }),
        fallback: undefined,
      });
      return result?.items;
    }
    yield* observer.skipStage("graph_recall", { query: graphQuery }, { reason: "activation_skipped", returnedItemCount: 0 });
  });

  const knowledgeQuery = retrievalPlan.queries.knowledge;
  const knowledge = Effect.gen(function* () {
    if (!allowMemoryRecall) {
      yield* observer.skipStage(
        "knowledge_recall",
        {
          query: knowledgeQuery,
          hasEmbeddingConfig: Boolean(input.embeddingConfig),
        },
        { reason: "surface_policy_disabled", returnedItemCount: 0 }
      );
      return;
    }
    if (knowledgeQuery) {
      const result = yield* traced(
        "knowledge_recall",
        {
          query: knowledgeQuery,
          hasEmbeddingConfig: Boolean(input.embeddingConfig),
        },
        knowledgeQuery,
        recallKnowledge({
          profileId: input.profileId,
          plan: retrievalPlan,
          embeddingConfig: input.embeddingConfig,
        }),
        {
          complete: (value) => ({
            keywordHitCount: value?.stats.keywordHitCount ?? 0,
            vectorHitCount: value?.stats.vectorHitCount ?? 0,
            returnedItemCount: value?.stats.returnedItemCount ?? 0,
            returnedItems: summarizeItems(value?.items),
          }),
          fallback: undefined,
        }
      );
      return result?.items;
    }
    yield* observer.skipStage(
      "knowledge_recall",
      {
        query: knowledgeQuery,
        hasEmbeddingConfig: Boolean(input.embeddingConfig),
      },
      { reason: "activation_skipped", returnedItemCount: 0 }
    );
  });

  const [temporalMemories, graphEvidence, knowledgeEvidence] = yield* Effect.all([temporal, graph, knowledge], {
    concurrency: 3,
  });
  return {
    retrievalSignals,
    retrievalPlan,
    retrievedEvidence: {
      temporalMemories,
      graphEvidence,
      knowledgeEvidence,
      retrievalReason: retrievalPlan.reasons[0] ?? "hybrid",
    } satisfies RetrievedEvidence,
  };
});

export { runRetrieval };
