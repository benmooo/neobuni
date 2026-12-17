import { getMemoryReasoningProviderConfig, getProviderConfig } from "@neobuni/db";
import { Effect } from "effect";

import { toOpenAICompatibleConfig } from "../digest/memory-provider-config";

const loadWebReasoningConfig = Effect.fnUntraced(function* (profileId: string) {
  const memoryConfig = toOpenAICompatibleConfig(yield* getMemoryReasoningProviderConfig(profileId));
  return memoryConfig ?? toOpenAICompatibleConfig(yield* getProviderConfig(profileId));
});

export { loadWebReasoningConfig };
