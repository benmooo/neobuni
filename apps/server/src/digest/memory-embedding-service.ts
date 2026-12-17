import { ValidationError } from "@neobuni/contracts";
import { Effect } from "effect";

import { type OpenAICompatibleConfig, ProviderService } from "../providers/ProviderService";

const MEMORY_EMBEDDING_DIMENSIONS = 1024;

const embedText = Effect.fn("memoryEmbedding.embedText")(function* (config: OpenAICompatibleConfig, text: string) {
  const provider = yield* ProviderService;
  const values = yield* provider.createEmbedding(config, text);

  if (values.length !== MEMORY_EMBEDDING_DIMENSIONS) {
    return yield* new ValidationError({ message: `Expected ${MEMORY_EMBEDDING_DIMENSIONS} embedding dimensions, received ${values.length}` });
  }

  return new Float32Array(values);
});

export type { OpenAICompatibleConfig };
export { embedText, MEMORY_EMBEDDING_DIMENSIONS };
