import { upsertMemoryEmbedding } from "@neobuni/db";
import { Effect } from "effect";

import { embedText, type OpenAICompatibleConfig } from "./memory-embedding-service";

const embedAndStoreMemory = Effect.fn("embedding.embedAndStoreMemory")(function* (config: OpenAICompatibleConfig, memoryId: string, content: string) {
  const embedding = yield* embedText(config, content);
  yield* upsertMemoryEmbedding(memoryId, embedding);
});

const embedQueryForSearch = Effect.fn("embedding.embedQueryForSearch")(function* (config: OpenAICompatibleConfig, query: string) {
  return yield* embedText(config, query);
});

export { embedAndStoreMemory, embedQueryForSearch };
