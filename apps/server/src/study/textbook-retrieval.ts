import type { StudyMaterialExcerpt } from "@neobuni/contracts";
import { textbookChaptersForTopics } from "@neobuni/core";
import { getKnowledgeChunksByIds, getMemoryEmbeddingProviderConfig, searchKnowledgeChunkTextFallback, searchSimilarKnowledgeChunks } from "@neobuni/db";
import { Effect } from "effect";

import { toOpenAICompatibleConfig } from "../digest/memory-provider-config";
import { parseChunkLocator } from "../memory/knowledge-locator";
import { ProviderService } from "../providers/ProviderService";

interface RetrievedExcerpt {
  chapter: string;
  chunkId: string;
  locator: string;
  page: number;
  pageEnd: number | null;
  text: string;
}

const MAX_EXCERPT_CHARS = 1200;
const MAX_EXCERPTS = 6;
const VECTOR_CANDIDATES = 80;
const KEYWORD_CANDIDATES = 40;

const toExcerpt = (chunk: { id: string; content: string }): RetrievedExcerpt | null => {
  const parsed = parseChunkLocator(chunk.content);
  if (!parsed) {
    return null;
  }
  const text = chunk.content.split("\n").slice(1).join("\n").trim().slice(0, MAX_EXCERPT_CHARS);
  return text.length < 40 ? null : { ...parsed, chunkId: chunk.id, text };
};

const inChapters = (excerpt: RetrievedExcerpt, chapters: number[]): boolean => {
  if (chapters.length === 0) {
    return true;
  }
  const match = /^第(\d+)章/.exec(excerpt.chapter);
  const chapter = match?.[1] ? Number(match[1]) : null;
  return chapter !== null && chapters.includes(chapter);
};

const uniqueByPage = (excerpts: RetrievedExcerpt[], limit: number): RetrievedExcerpt[] => {
  const seen = new Set<number>();
  const result: RetrievedExcerpt[] = [];
  for (const excerpt of excerpts) {
    if (seen.has(excerpt.page)) {
      continue;
    }
    seen.add(excerpt.page);
    result.push(excerpt);
    if (result.length >= limit) {
      break;
    }
  }
  return result;
};

const retrieveTextbookExcerpts = Effect.fn("study.retrieveTextbookExcerpts")(function* (input: {
  limit?: number;
  profileId: string;
  query: string;
  topicIds: string[];
}) {
  const limit = input.limit ?? MAX_EXCERPTS;
  const chapters = textbookChaptersForTopics(input.topicIds);
  const embeddingConfig = toOpenAICompatibleConfig(yield* getMemoryEmbeddingProviderConfig(input.profileId));
  let chunkIds: string[] = [];
  if (embeddingConfig) {
    const provider = yield* ProviderService;
    chunkIds = yield* Effect.gen(function* () {
      const values = yield* provider.createEmbedding(embeddingConfig, input.query);
      if (values.length !== 1024) {
        return [];
      }
      const hits = yield* searchSimilarKnowledgeChunks(Float32Array.from(values), VECTOR_CANDIDATES);
      return hits.map((hit) => hit.chunkId);
    }).pipe(
      Effect.catchTags({
        ConflictError: (error) => Effect.logWarning("Vector textbook retrieval failed; using keyword fallback", error).pipe(Effect.as([] as string[])),
        DbError: (error) => Effect.logWarning("Vector textbook retrieval failed; using keyword fallback", error).pipe(Effect.as([] as string[])),
        ProviderError: (error) => Effect.logWarning("Vector textbook retrieval failed; using keyword fallback", error).pipe(Effect.as([] as string[])),
        ProviderRateLimitError: (error) => Effect.logWarning("Vector textbook retrieval failed; using keyword fallback", error).pipe(Effect.as([] as string[])),
        ProviderTimeoutError: (error) => Effect.logWarning("Vector textbook retrieval failed; using keyword fallback", error).pipe(Effect.as([] as string[])),
        ValidationError: (error) => Effect.logWarning("Vector textbook retrieval failed; using keyword fallback", error).pipe(Effect.as([] as string[])),
      })
    );
  }
  if (chunkIds.length === 0) {
    const hits = yield* searchKnowledgeChunkTextFallback({
      keywords: input.query.split(/\s+/).filter(Boolean),
      limit: KEYWORD_CANDIDATES,
      profileId: input.profileId,
      query: input.query,
    });
    chunkIds = hits.map((hit) => hit.chunkId);
  }
  if (chunkIds.length === 0) {
    return [];
  }
  const chunks = yield* getKnowledgeChunksByIds(chunkIds);
  const byId = new Map(chunks.map((chunk) => [chunk.id, chunk]));
  const ordered = chunkIds
    .flatMap((chunkId) => {
      const chunk = byId.get(chunkId);
      const excerpt = chunk ? toExcerpt(chunk) : null;
      return excerpt ? [excerpt] : [];
    })
    .filter((excerpt) => inChapters(excerpt, chapters));
  return uniqueByPage(ordered, limit);
});

const toMaterialExcerpts = (excerpts: RetrievedExcerpt[]): StudyMaterialExcerpt[] =>
  excerpts.map(({ chapter, locator, page, pageEnd, text }) => ({ chapter, locator, page, pageEnd, text }));

export type { RetrievedExcerpt };
export { retrieveTextbookExcerpts, toMaterialExcerpts };
