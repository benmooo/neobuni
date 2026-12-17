import { computeMemoryScore, distanceToSimilarity, type MemoryEntry, rankMemories, type ScoredMemory, surfaceMemories } from "@neobuni/core";
import { getMemoriesByIdsWithStatuses, listRecentMemories, listUnresolvedMemories, searchSimilarMemories } from "@neobuni/db";
import { Effect } from "effect";

import { embedQueryForSearch } from "../digest/embedding-service";
import type { OpenAICompatibleConfig } from "../digest/memory-embedding-service";

interface RecallInput {
  embeddingConfig: OpenAICompatibleConfig;
  limit?: number;
  profileId: string;
  query: string;
  queryKeywords: string[];
}
interface RecalledMemory {
  content: string;
  id: string;
  importance: number;
  keywords: readonly string[];
  similarity: number;
  sourceTier: "vector_hit" | "unresolved_carryover" | "recent_continuity";
  type: string;
}

const recallMemories = Effect.fn("temporalMemory.recallMemories")(function* ({ profileId, query, queryKeywords, embeddingConfig, limit = 5 }: RecallInput) {
  const queryEmbedding = yield* embedQueryForSearch(embeddingConfig, query);
  const candidates = yield* searchSimilarMemories(queryEmbedding, 20);
  if (candidates.length === 0) {
    return [] as RecalledMemory[];
  }
  const fullMemories = yield* getMemoriesByIdsWithStatuses(
    candidates.map((candidate) => candidate.memoryId),
    { status: "active" }
  );
  const distances = new Map(candidates.map((candidate) => [candidate.memoryId, candidate.distance]));
  const scored: ScoredMemory[] = fullMemories.map((memory) => {
    const distance = distances.get(memory.id) ?? Number.POSITIVE_INFINITY;
    const keywordScore =
      queryKeywords.length === 0
        ? 0
        : queryKeywords.filter((keyword) => memory.keywords.some((item) => item.toLowerCase() === keyword.toLowerCase())).length / queryKeywords.length;
    return {
      memoryId: memory.id,
      vectorSimilarity: distanceToSimilarity(distance),
      keywordScore,
      importance: memory.importance,
      finalScore: computeMemoryScore({ vectorDistance: distance, queryKeywords, memoryKeywords: memory.keywords, importance: memory.importance }),
    };
  });
  const toEntry = (memory: (typeof fullMemories)[number], similarity?: number): MemoryEntry => ({
    id: memory.id,
    content: memory.content,
    type: memory.type,
    keywords: memory.keywords,
    importance: memory.importance,
    unresolved: memory.unresolved,
    createdAt: memory.createdAt,
    similarity,
  });
  const memoryById = new Map(fullMemories.map((memory) => [memory.id, memory]));
  const scoredEntries = rankMemories(scored, 0.45, limit)
    .map((ranked) => {
      const memory = memoryById.get(ranked.memoryId);
      return memory ? toEntry(memory, ranked.vectorSimilarity) : null;
    })
    .filter((entry): entry is MemoryEntry => entry !== null);
  const [unresolved, recent] = yield* Effect.all([listUnresolvedMemories(profileId, 2), listRecentMemories(profileId, 3, 8)]);
  const { memories, tiers } = surfaceMemories(
    scoredEntries,
    unresolved.map((memory) => toEntry(memory)),
    recent.map((memory) => toEntry(memory))
  );
  const sourceTierById = new Map<string, RecalledMemory["sourceTier"]>([
    ...tiers.topicRelated.map((id) => [id, "vector_hit"] as const),
    ...tiers.unresolved.map((id) => [id, "unresolved_carryover"] as const),
    ...tiers.recent.map((id) => [id, "recent_continuity"] as const),
  ]);
  return memories.map((memory) => ({
    id: memory.id,
    content: memory.content,
    type: memory.type,
    keywords: memory.keywords,
    importance: memory.importance,
    similarity: memory.similarity ?? 0,
    sourceTier: sourceTierById.get(memory.id) ?? "vector_hit",
  }));
});

export type { RecalledMemory, RecallInput };
export { recallMemories };
