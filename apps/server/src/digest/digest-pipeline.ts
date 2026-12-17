import { createMemory, getDigestAnchor, listMessages, upsertDigestAnchor } from "@neobuni/db";
import { Effect } from "effect";

import { projectMemoriesToGraph } from "../memory/graph-projector";
import { type RecalledMemory, recallMemories } from "../memory/temporal-memory-store";
import { embedAndStoreMemory } from "./embedding-service";
import { extractMemories, type OpenAICompatibleConfig, runInstantDigestLLM } from "./memory-reasoning-service";

interface DigestResult {
  memoriesCreated: number;
  messagesProcessed: number;
}
interface InstantDigestOutput {
  keywords: string[];
  memories: RecalledMemory[];
  shouldRecall: boolean;
}

const BATCH_SIZE = 20;

const runManualDigest = Effect.fn("digest.runManualDigest")(function* (
  profileId: string,
  conversationId: string,
  reasoningConfig: OpenAICompatibleConfig,
  embeddingConfig: OpenAICompatibleConfig
) {
  const anchor = yield* getDigestAnchor(profileId, conversationId);
  const allMessages = yield* listMessages(conversationId);
  const messagesToProcess = anchor ? allMessages.filter((message) => message.createdAt > anchor.lastMessageTs) : allMessages;
  if (messagesToProcess.length === 0) {
    return { memoriesCreated: 0, messagesProcessed: 0 } satisfies DigestResult;
  }
  const batches: (typeof messagesToProcess)[] = [];
  for (let index = 0; index < messagesToProcess.length; index += BATCH_SIZE) {
    batches.push(messagesToProcess.slice(index, index + BATCH_SIZE));
  }
  const createdMemories = yield* Effect.forEach(batches, (batch) =>
    Effect.gen(function* () {
      const extracted = yield* extractMemories(
        reasoningConfig,
        batch.map((message) => `[${message.createdAt}] ${message.role === "user" ? "User" : "AI"}: ${message.content}`).join("\n")
      );
      const firstTs = batch[0]?.createdAt ?? null;
      const lastTs = batch.at(-1)?.createdAt ?? null;
      const createdBatch: Array<{
        id: string;
        content: string;
        type: "event" | "thought" | "preference" | "fact" | "task";
        keywords: string[];
        unresolved: boolean;
        sourceStartTs: string | null;
        sourceEndTs: string | null;
      }> = [];
      for (const memory of extracted) {
        const created = yield* createMemory(profileId, {
          content: memory.content,
          type: memory.type,
          keywords: memory.keywords,
          importance: memory.importance,
          sourceStartTs: firstTs,
          sourceEndTs: lastTs,
          unresolved: memory.unresolved,
        });
        yield* embedAndStoreMemory(embeddingConfig, created.id, created.content).pipe(
          Effect.catchTags({
            ConflictError: (error) => Effect.logWarning(`Failed to embed memory ${created.id}`, error),
            DbError: (error) => Effect.logWarning(`Failed to embed memory ${created.id}`, error),
            ProviderError: (error) => Effect.logWarning(`Failed to embed memory ${created.id}`, error),
            ProviderRateLimitError: (error) => Effect.logWarning(`Failed to embed memory ${created.id}`, error),
            ProviderTimeoutError: (error) => Effect.logWarning(`Failed to embed memory ${created.id}`, error),
            ValidationError: (error) => Effect.logWarning(`Failed to embed memory ${created.id}`, error),
          })
        );
        createdBatch.push({
          id: created.id,
          content: created.content,
          type: created.type,
          keywords: created.keywords,
          unresolved: created.unresolved,
          sourceStartTs: created.sourceStartTs,
          sourceEndTs: created.sourceEndTs,
        });
      }
      return createdBatch;
    })
  ).pipe(Effect.map((groups) => groups.flat()));
  yield* projectMemoriesToGraph(profileId, createdMemories).pipe(
    Effect.catchTags({
      ConflictError: (error) => Effect.logWarning("Failed to project digest memories into graph", error),
      DbError: (error) => Effect.logWarning("Failed to project digest memories into graph", error),
    })
  );
  const lastMessage = messagesToProcess.at(-1);
  if (lastMessage) {
    yield* upsertDigestAnchor(profileId, conversationId, lastMessage.id, lastMessage.createdAt);
  }
  return { memoriesCreated: createdMemories.length, messagesProcessed: messagesToProcess.length } satisfies DigestResult;
});

const runInstantDigest = Effect.fn("digest.runInstantDigest")(function* (
  profileId: string,
  userMessage: string,
  reasoningConfig: OpenAICompatibleConfig,
  embeddingConfig: OpenAICompatibleConfig
) {
  const result = yield* runInstantDigestLLM(reasoningConfig, userMessage);
  if (!result.shouldRecall) {
    return { shouldRecall: false, keywords: [], memories: [] } satisfies InstantDigestOutput;
  }
  const memories = yield* recallMemories({ profileId, query: userMessage, queryKeywords: result.keywords, embeddingConfig });
  return { shouldRecall: true, keywords: result.keywords, memories } satisfies InstantDigestOutput;
});

export type { DigestResult, InstantDigestOutput };
export { runInstantDigest, runManualDigest };
