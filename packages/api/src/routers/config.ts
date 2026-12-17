import {
  agentConfigInputSchema,
  type ProviderConfig,
  providerConfigInputSchema,
  soulConfigInputSchema,
  webSearchProviderConfigInputSchema,
} from "@neobuni/contracts";
import {
  getAgentConfig,
  getDatabaseHealth,
  getMemoryEmbeddingProviderConfig,
  getMemoryReasoningProviderConfig,
  getProviderConfig,
  getSoulConfig,
  getWebSearchProviderConfig,
  upsertAgentConfig,
  upsertProviderConfig,
  upsertSoulConfig,
} from "@neobuni/db";
import { Effect } from "effect";

import { procedure, procedureWithInput, routesFor } from "./shared";

const configRoute = routesFor(["Config"]);
const WEB_SEARCH_MODEL = "deepseek-search";

const summarizeProviderConfig = (config: ProviderConfig | null) =>
  config
    ? {
        configured: true,
        enabled: config.enabled,
        provider: config.provider,
        protocol: config.protocol,
        model: config.model,
        baseUrl: config.baseUrl,
        hasApiKey: config.apiKey.trim().length > 0,
      }
    : {
        configured: false,
        enabled: false,
        provider: null,
        protocol: null,
        model: null,
        baseUrl: null,
        hasApiKey: false,
      };

const runtime = procedure(
  "config.runtime",
  configRoute(
    "GET",
    "/config/runtime",
    "Get the runtime configuration summary",
    "Return the database runtime status plus a redacted summary of the chat, memory embedding, memory reasoning, and web search providers."
  ),
  (context) =>
    Effect.gen(function* () {
      const [chatConfig, memoryEmbeddingConfig, memoryReasoningConfig, webSearchConfig, database] = yield* Effect.all(
        [
          getProviderConfig(context.profileId),
          getMemoryEmbeddingProviderConfig(context.profileId),
          getMemoryReasoningProviderConfig(context.profileId),
          getWebSearchProviderConfig(context.profileId),
          getDatabaseHealth,
        ],
        { concurrency: "unbounded" }
      );
      return {
        profileId: context.profileId,
        database,
        providers: {
          chat: summarizeProviderConfig(chatConfig),
          memoryEmbedding: summarizeProviderConfig(memoryEmbeddingConfig),
          memoryReasoning: summarizeProviderConfig(memoryReasoningConfig),
          webSearch: summarizeProviderConfig(webSearchConfig),
        },
      };
    })
);

const agent = {
  get: procedure(
    "config.agent.get",
    configRoute(
      "GET",
      "/config/agent",
      "Get the agent configuration",
      "Return the assistant name, avatar, user name, and user persona for the current profile."
    ),
    (context) => getAgentConfig(context.profileId)
  ),
  update: procedureWithInput(
    "config.agent.update",
    configRoute(
      "PUT",
      "/config/agent",
      "Replace the agent configuration",
      "Upsert the assistant name, avatar, user name, and user persona for the current profile."
    ),
    agentConfigInputSchema,
    (input, context) => upsertAgentConfig(context.profileId, input)
  ),
};

const soul = {
  get: procedure(
    "config.soul.get",
    configRoute(
      "GET",
      "/config/soul",
      "Get the soul configuration",
      "Return the assistant name, temperament, relationship, values, drives, and expression settings."
    ),
    (context) => getSoulConfig(context.profileId)
  ),
  update: procedureWithInput(
    "config.soul.update",
    configRoute(
      "PUT",
      "/config/soul",
      "Replace the soul configuration",
      "Upsert the assistant temperament, relationship, values, drives, and expression settings."
    ),
    soulConfigInputSchema,
    (input, context) =>
      upsertSoulConfig(context.profileId, {
        ...input,
        values: {
          immutableCore: [...input.values.immutableCore],
          primary: [...input.values.primary],
          antiValues: [...input.values.antiValues],
        },
        drives: { ...input.drives, priorityOrder: [...input.drives.priorityOrder] },
      })
  ),
};

const provider = {
  get: procedure(
    "config.provider.get",
    configRoute(
      "GET",
      "/config/provider",
      "Get the chat provider configuration",
      "Return the chat provider configuration, including the API key; treat the response as a secret."
    ),
    (context) => getProviderConfig(context.profileId)
  ),
  update: procedureWithInput(
    "config.provider.update",
    configRoute(
      "PUT",
      "/config/provider",
      "Replace the chat provider configuration",
      "Upsert the chat provider vendor, protocol, model, base URL, API key, and enabled flag."
    ),
    providerConfigInputSchema,
    (input, context) => upsertProviderConfig(context.profileId, "chat", input)
  ),
  memoryEmbedding: {
    get: procedure(
      "config.provider.memoryEmbedding.get",
      configRoute(
        "GET",
        "/config/provider/memory-embedding",
        "Get the memory embedding provider",
        "Return the provider used to embed memories and knowledge chunks, including the API key."
      ),
      (context) => getMemoryEmbeddingProviderConfig(context.profileId)
    ),
    update: procedureWithInput(
      "config.provider.memoryEmbedding.update",
      configRoute(
        "PUT",
        "/config/provider/memory-embedding",
        "Replace the memory embedding provider",
        "Upsert the provider used to embed memories and knowledge chunks."
      ),
      providerConfigInputSchema,
      (input, context) => upsertProviderConfig(context.profileId, "memory_embedding", input)
    ),
  },
  memoryReasoning: {
    get: procedure(
      "config.provider.memoryReasoning.get",
      configRoute(
        "GET",
        "/config/provider/memory-reasoning",
        "Get the memory reasoning provider",
        "Return the provider used for memory digests, grading, and lesson enrichment, including the API key."
      ),
      (context) => getMemoryReasoningProviderConfig(context.profileId)
    ),
    update: procedureWithInput(
      "config.provider.memoryReasoning.update",
      configRoute(
        "PUT",
        "/config/provider/memory-reasoning",
        "Replace the memory reasoning provider",
        "Upsert the provider used for memory digests, grading, and lesson enrichment."
      ),
      providerConfigInputSchema,
      (input, context) => upsertProviderConfig(context.profileId, "memory_reasoning", input)
    ),
  },
  webSearch: {
    get: procedure(
      "config.provider.webSearch.get",
      configRoute(
        "GET",
        "/config/provider/web-search",
        "Get the web search provider",
        "Return the DeepSeek Search/Fetch configuration used by Study Scout, including the API key. This key is independent from the chat and memory providers."
      ),
      (context) => getWebSearchProviderConfig(context.profileId)
    ),
    update: procedureWithInput(
      "config.provider.webSearch.update",
      configRoute(
        "PUT",
        "/config/provider/web-search",
        "Replace the web search provider",
        "Upsert the DeepSeek Search/Fetch key, base URL, and enabled flag. Search is billed against the DeepSeek platform balance and is not proxied by inference gateways."
      ),
      webSearchProviderConfigInputSchema,
      (input, context) => upsertProviderConfig(context.profileId, "web_search", { ...input, model: WEB_SEARCH_MODEL, protocol: "openai" })
    ),
  },
};

export const configRouter = { runtime, agent, soul, provider };
