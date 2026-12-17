import { createHash } from "node:crypto";

import { extractMemoryKeywords } from "@neobuni/core";
import {
  createKnowledgeChunk,
  createKnowledgeDocument,
  createKnowledgeFacts,
  findKnowledgeDocumentByChecksum,
  upsertKnowledgeChunkEmbedding,
  upsertKnowledgeChunkFts,
} from "@neobuni/db";
import { Effect, Option, Schema } from "effect";

import { embedQueryForSearch } from "../digest/embedding-service";
import { decodeModelJson } from "../digest/llm-json";
import { type OpenAICompatibleConfig, ProviderService } from "../providers/ProviderService";

interface KnowledgeIngestResult {
  chunkCount: number;
  created: boolean;
  documentId: string;
  factCount: number;
}

const FACT_EXTRACTION_PROMPT = `Extract factual triples from the knowledge chunk.

Return a JSON array. Each item must be:
{
  "subject": string,
  "predicate": string,
  "object": string,
  "confidence": number
}

Rules:
- Keep facts atomic.
- Do not invent information.
- If the chunk has no clear factual statements, return [].
- Return valid JSON only.`;

const rawFactSchema = Schema.Struct({
  confidence: Schema.optional(Schema.Unknown),
  object: Schema.optional(Schema.Unknown),
  predicate: Schema.optional(Schema.Unknown),
  subject: Schema.optional(Schema.Unknown),
});
const factResponseSchema = Schema.Array(rawFactSchema);

const estimateTokenCount = (text: string) => Math.max(1, Math.round(text.trim().length / 4));

const splitIntoChunks = (content: string, maxChars = 900) => {
  const paragraphs = content
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  const chunks: string[] = [];
  let current = "";
  for (const paragraph of paragraphs.length > 0 ? paragraphs : [content.trim()]) {
    if (paragraph.length > maxChars) {
      for (const sentence of paragraph.split(/(?<=[.!?。！？])\s+/)) {
        if ((current + sentence).length > maxChars && current.length > 0) {
          chunks.push(current.trim());
          current = sentence;
        } else {
          current = `${current} ${sentence}`.trim();
        }
      }
      continue;
    }
    if ((current + paragraph).length > maxChars && current.length > 0) {
      chunks.push(current.trim());
      current = paragraph;
      continue;
    }
    current = `${current}\n\n${paragraph}`.trim();
  }
  if (current.length > 0) {
    chunks.push(current.trim());
  }
  return chunks.filter((chunk) => chunk.length > 0);
};

const trimString = (value: unknown) => (typeof value === "string" ? value.trim() : "");

const extractFactsForChunk = Effect.fnUntraced(function* (reasoningConfig: OpenAICompatibleConfig, content: string) {
  const provider = yield* ProviderService;
  const response = yield* provider.createChatCompletion(reasoningConfig, [
    { role: "system", content: FACT_EXTRACTION_PROMPT },
    { role: "user", content },
  ]);
  const parsed = Option.getOrElse(decodeModelJson(factResponseSchema, response), () => [] as (typeof rawFactSchema.Type)[]);
  return parsed
    .map((item) => ({
      subject: trimString(item.subject),
      predicate: trimString(item.predicate),
      object: trimString(item.object),
      confidence: typeof item.confidence === "number" && Number.isFinite(item.confidence) ? item.confidence : 0.7,
    }))
    .filter((item) => item.subject && item.predicate && item.object);
});

const ingestKnowledgeDocument = Effect.fn("knowledge.ingestKnowledgeDocument")(function* (input: {
  profileId: string | null;
  title: string;
  content: string;
  sourceType: string;
  sourceUri?: string | null;
  scope?: "profile" | "global";
  trustLevel?: "imported" | "curated" | "system";
  embeddingConfig?: OpenAICompatibleConfig | null;
  reasoningConfig?: OpenAICompatibleConfig | null;
}) {
  const checksum = createHash("sha256").update(`${input.title}\n${input.content}`).digest("hex");
  const existing = yield* findKnowledgeDocumentByChecksum({ checksum, profileId: input.profileId });
  if (existing) {
    return { documentId: existing.id, created: false, chunkCount: 0, factCount: 0 };
  }
  const document = yield* createKnowledgeDocument({
    profileId: input.profileId,
    scope: input.scope ?? "profile",
    title: input.title,
    sourceType: input.sourceType,
    sourceUri: input.sourceUri ?? null,
    trustLevel: input.trustLevel ?? "imported",
    checksum,
  });
  const chunks = splitIntoChunks(input.content);
  const factCounts = yield* Effect.forEach(chunks, (content, chunkIndex) =>
    Effect.gen(function* () {
      const chunk = yield* createKnowledgeChunk({
        documentId: document.id,
        chunkIndex,
        content,
        keywords: Array.from(new Set(extractMemoryKeywords(content))).slice(0, 8),
        tokenCount: estimateTokenCount(content),
      });
      yield* upsertKnowledgeChunkFts({ chunkId: chunk.id, content: chunk.content, keywords: chunk.keywords });
      if (input.embeddingConfig) {
        yield* upsertKnowledgeChunkEmbedding(chunk.id, yield* embedQueryForSearch(input.embeddingConfig, chunk.content));
      }
      if (!input.reasoningConfig) {
        return 0;
      }
      const facts = yield* extractFactsForChunk(input.reasoningConfig, chunk.content);
      const created = yield* createKnowledgeFacts(
        facts.map((fact) => ({
          documentId: document.id,
          chunkId: chunk.id,
          subject: fact.subject,
          predicate: fact.predicate,
          object: fact.object,
          confidence: fact.confidence,
        }))
      );
      return created.length;
    })
  );
  return {
    documentId: document.id,
    created: true,
    chunkCount: chunks.length,
    factCount: factCounts.reduce((sum, count) => sum + count, 0),
  } satisfies KnowledgeIngestResult;
});

export type { KnowledgeIngestResult };
export { ingestKnowledgeDocument };
