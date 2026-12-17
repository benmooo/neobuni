import type { MemoryStatus } from "@neobuni/contracts";
import { deleteMemoryEmbedding } from "@neobuni/db";
import { Effect } from "effect";

import { embedAndStoreMemory } from "../digest/embedding-service";
import type { OpenAICompatibleConfig } from "../digest/memory-embedding-service";

const syncMemoryEmbedding = Effect.fn("memory.syncMemoryEmbedding")(function* (input: {
  embeddingConfig: OpenAICompatibleConfig | null;
  memoryId: string;
  content: string;
  status: MemoryStatus;
}) {
  if (!input.embeddingConfig) {
    return;
  }
  if (input.status !== "active") {
    yield* deleteMemoryEmbedding(input.memoryId).pipe(
      Effect.catchTags({
        ConflictError: (error) => Effect.logWarning(`Failed to delete memory embedding ${input.memoryId}`, error),
        DbError: (error) => Effect.logWarning(`Failed to delete memory embedding ${input.memoryId}`, error),
      })
    );
    return;
  }
  yield* embedAndStoreMemory(input.embeddingConfig, input.memoryId, input.content);
});

export { syncMemoryEmbedding };
