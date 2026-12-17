import { getMemoryReasoningProviderConfig, getProviderConfig } from "@neobuni/db";
import { Effect } from "effect";

import { toOpenAICompatibleConfig } from "../digest/memory-provider-config";
import type { OpenAICompatibleConfig } from "../providers/openai-compatible-client";
import { buildOpenCodeHeaders } from "../providers/opencode";

type ProviderConfigRecord = Effect.Success<ReturnType<typeof getProviderConfig>>;

const toStudyConfig = (config: ProviderConfigRecord | null, profileId: string): OpenAICompatibleConfig | null => {
  const base = toOpenAICompatibleConfig(config);
  if (!base) {
    return null;
  }
  return config?.provider === "opencode" ? { ...base, headers: buildOpenCodeHeaders({ sessionId: `study:${profileId}` }) } : base;
};

const resolveStudyReasoningConfig = Effect.fn("study.resolveReasoningConfig")(function* (profileId: string) {
  const [reasoning, chat] = yield* Effect.all([getMemoryReasoningProviderConfig(profileId), getProviderConfig(profileId)], { concurrency: "unbounded" });
  return toStudyConfig(reasoning, profileId) ?? toStudyConfig(chat, profileId);
});

export { resolveStudyReasoningConfig };
