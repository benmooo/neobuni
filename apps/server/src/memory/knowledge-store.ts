import type { EvidenceItem, RetrievalPlan } from "@neobuni/contracts";
import { distanceToSimilarity } from "@neobuni/core";
import {
  getKnowledgeChunksByIds,
  searchKnowledgeChunkText,
  searchKnowledgeChunkTextFallback,
  searchKnowledgeFacts,
  searchSimilarKnowledgeChunks,
} from "@neobuni/db";
import { Effect } from "effect";

import { embedQueryForSearch } from "../digest/embedding-service";
import type { OpenAICompatibleConfig } from "../providers/ProviderService";
import { parseChunkLocator } from "./knowledge-locator";

interface KnowledgeSearchItem {
  chapter: string | null;
  chunkId: string;
  chunkIndex: number;
  documentId: string;
  documentTitle: string;
  keywords: string[];
  locator: string | null;
  page: number | null;
  pageEnd: number | null;
  score: number;
  text: string;
  tokenCount: number;
}
interface KnowledgeSearchStats {
  keywordHitCount: number;
  returnedItemCount: number;
  vectorHitCount: number;
}
interface KnowledgeSearchResult {
  items: KnowledgeSearchItem[];
  stats: KnowledgeSearchStats;
  store: "knowledge";
}
interface KnowledgeRecallResult {
  items: EvidenceItem[];
  stats: KnowledgeSearchStats;
  store: "knowledge";
}

const unique = <T>(values: T[]) => Array.from(new Set(values));
const raiseScore = (map: Map<string, number>, id: string, score: number) => map.set(id, Math.max(map.get(id) ?? 0, score));

const searchKnowledge = Effect.fn("knowledge.searchKnowledge")(function* (input: {
  documentTitle?: string;
  embeddingConfig?: OpenAICompatibleConfig | null;
  keywords?: string[];
  limit: number;
  profileId: string;
  query: string;
}) {
  const matchQuery = unique(input.keywords ?? []).join(" OR ") || input.query;
  const keywordHits = yield* searchKnowledgeChunkText(matchQuery, input.limit * 3);
  const fallbackHits =
    keywordHits.length > 0
      ? []
      : yield* searchKnowledgeChunkTextFallback({ profileId: input.profileId, query: input.query, keywords: input.keywords ?? [], limit: input.limit * 3 });
  const queryEmbedding = input.embeddingConfig && input.query.trim().length > 0 ? yield* embedQueryForSearch(input.embeddingConfig, input.query) : null;
  const vectorHits = queryEmbedding ? yield* searchSimilarKnowledgeChunks(queryEmbedding, input.limit * 3) : [];
  const chunks = yield* getKnowledgeChunksByIds(
    unique([...keywordHits.map((hit) => hit.chunkId), ...fallbackHits.map((hit) => hit.chunkId), ...vectorHits.map((hit) => hit.chunkId)])
  );
  const keywordScores = new Map<string, number>();
  const vectorScores = new Map<string, number>();
  for (const hit of [...keywordHits, ...fallbackHits]) {
    raiseScore(keywordScores, hit.chunkId, hit.score);
  }
  for (const hit of vectorHits) {
    raiseScore(vectorScores, hit.chunkId, distanceToSimilarity(hit.distance) * 0.92);
  }
  const titleFilter = input.documentTitle?.trim().toLowerCase();
  const allowedChunks = chunks
    .filter(
      (chunk) =>
        chunk.document.status === "active" &&
        (chunk.document.profileId === input.profileId || chunk.document.profileId === null || chunk.document.scope === "global") &&
        (!titleFilter || chunk.document.title.toLowerCase().includes(titleFilter))
    )
    .map((chunk) => ({ ...chunk, hybridScore: Math.max(vectorScores.get(chunk.id) ?? 0, (keywordScores.get(chunk.id) ?? 0) * 0.5) }))
    .filter((chunk) => chunk.hybridScore > 0)
    .sort((left, right) => right.hybridScore - left.hybridScore)
    .slice(0, input.limit);
  const items = allowedChunks.map((chunk): KnowledgeSearchItem => {
    const locator = parseChunkLocator(chunk.content);
    return {
      chapter: locator?.chapter ?? null,
      chunkId: chunk.id,
      chunkIndex: chunk.chunkIndex,
      documentId: chunk.document.id,
      documentTitle: chunk.document.title,
      keywords: chunk.keywords,
      locator: locator?.locator ?? null,
      page: locator?.page ?? null,
      pageEnd: locator?.pageEnd ?? null,
      score: chunk.hybridScore,
      text: locator ? chunk.content.split("\n").slice(1).join("\n").trim() : chunk.content.trim(),
      tokenCount: chunk.tokenCount,
    };
  });
  return {
    items,
    stats: { keywordHitCount: keywordHits.length + fallbackHits.length, returnedItemCount: items.length, vectorHitCount: vectorHits.length },
    store: "knowledge",
  } satisfies KnowledgeSearchResult;
});

const recallKnowledge = Effect.fn("knowledge.recallKnowledge")(function* (input: {
  profileId: string;
  plan: RetrievalPlan;
  embeddingConfig?: OpenAICompatibleConfig | null;
}) {
  const query = input.plan.queries.knowledge;
  if (!query) {
    return null;
  }
  const searched = yield* searchKnowledge({
    embeddingConfig: input.embeddingConfig,
    keywords: query.keywords,
    limit: query.limit,
    profileId: input.profileId,
    query: query.query,
  });
  const reason = input.plan.reasons.includes("world_knowledge") ? "world_knowledge" : (input.plan.reasons[0] ?? "hybrid");
  const chunkItems: EvidenceItem[] = searched.items.map((item) => ({
    id: `knowledge-chunk-${item.chunkId}`,
    store: "knowledge",
    kind: "chunk",
    title: item.documentTitle,
    content: item.text,
    score: 0.5 + Math.min(item.score, 1) * 0.42,
    confidence: Math.min(item.score, 1),
    recency: null,
    retrievalReason: reason,
    provenance: { sourceType: "knowledge_chunk", sourceId: item.chunkId, citationLabel: item.documentTitle },
    metadata: {
      documentId: item.documentId,
      documentTitle: item.documentTitle,
      chunkIndex: item.chunkIndex,
      tokenCount: item.tokenCount,
      keywords: item.keywords,
    },
  }));
  const facts = yield* searchKnowledgeFacts({ profileId: input.profileId, terms: unique([query.query, ...query.keywords]), limit: query.limit });
  const factItems: EvidenceItem[] = facts.map((fact) => ({
    id: `knowledge-fact-${fact.id}`,
    store: "knowledge",
    kind: "fact",
    title: fact.document.title,
    content: `${fact.subject} ${fact.predicate} ${fact.object}`,
    score: 0.56 + Math.min(fact.confidence, 1) * 0.3,
    confidence: fact.confidence,
    recency: null,
    retrievalReason: "world_knowledge",
    provenance: { sourceType: "document", sourceId: fact.document.id, citationLabel: fact.document.title },
    metadata: { factId: fact.id, documentId: fact.document.id, chunkId: fact.chunkId, subject: fact.subject, predicate: fact.predicate, object: fact.object },
  }));
  return {
    items: [...factItems, ...chunkItems].sort((left, right) => right.score - left.score).slice(0, query.limit),
    stats: searched.stats,
    store: "knowledge",
  } satisfies KnowledgeRecallResult;
});

export type { KnowledgeRecallResult, KnowledgeSearchItem, KnowledgeSearchResult, KnowledgeSearchStats };
export { recallKnowledge, searchKnowledge };
