import {
  HttpStatusError,
  OPENCODE_DEFAULT_BASE_URL,
  ProviderError,
  type ProviderProtocol,
  type ProviderRateLimitError,
  type ProviderTimeoutError,
  type ProviderVendor,
  providerProtocolSchema,
  providerVendorSchema,
  ValidationError,
} from "@neobuni/contracts";
import type { AnyTextAdapter } from "@tanstack/ai";
import { createAnthropicChat } from "@tanstack/ai-anthropic";
import { createOpenaiChat, createOpenaiChatCompletions, type OpenAIChatModel } from "@tanstack/ai-openai";
import { createOpenRouterText } from "@tanstack/ai-openrouter";
import { Context, Effect, Layer, Schema } from "effect";

import { HttpClient, toProviderError } from "../effect/http";
import { createDeepSeekAnthropicAdapter } from "./deepseek-anthropic-adapter";
import { createMockTextAdapter } from "./mock-text-adapter";

const nonEmptyTrimmedString = Schema.Trim.check(Schema.isMinLength(1));
const urlString = Schema.Trim.check(
  Schema.makeFilter((value: string) => URL.canParse(value), {
    message: "Expected a valid URL",
  })
);

export const openAICompatibleConfigSchema = Schema.Struct({
  apiKey: nonEmptyTrimmedString,
  model: nonEmptyTrimmedString,
  baseUrl: Schema.optional(urlString),
  dimensions: Schema.optional(Schema.Int.check(Schema.isGreaterThan(0))),
  headers: Schema.optional(Schema.Record(Schema.String, Schema.String)),
});

export type OpenAICompatibleConfig = typeof openAICompatibleConfigSchema.Type;

export const openAICompatibleMessageSchema = Schema.Struct({
  content: Schema.String,
  role: Schema.Literals(["system", "user", "assistant"]),
});

export type OpenAICompatibleMessage = typeof openAICompatibleMessageSchema.Type;

export interface OpenAICompatibleChatOptions {
  readonly maxTokens?: number;
  readonly signal?: AbortSignal;
  readonly stream?: boolean;
  readonly temperature?: number;
}

interface ProviderConfigShape {
  apiKey: string;
  baseUrl: string;
  enabled: boolean;
  model: string;
  protocol: ProviderProtocol;
  provider: ProviderVendor;
}

const providerConfigFields = {
  apiKey: Schema.String,
  baseUrl: Schema.String,
  enabled: Schema.Boolean,
  model: Schema.String,
  protocol: providerProtocolSchema,
  provider: providerVendorSchema,
} satisfies Schema.Struct.Fields;

const protocolRules = [
  ["openai", "openai", "OpenAI vendor must use the OpenAI protocol."],
  ["openrouter", "openai", "OpenRouter vendor must use the OpenAI protocol."],
  ["anthropic", "anthropic", "Anthropic vendor must use the Anthropic protocol."],
  ["qwen", "openai", "Qwen vendor currently supports only the OpenAI protocol."],
  ["opencode", "openai", "OpenCode vendor must use the OpenAI protocol."],
] as const;

const validateProviderConfig = (config: ProviderConfig): string | undefined => {
  if (!config.enabled) {
    return;
  }
  if (config.provider === "mock" && config.protocol !== "mock") {
    return "Mock provider must use the mock protocol.";
  }
  if (config.protocol === "mock" && config.provider !== "mock") {
    return "Only the mock provider can use the mock protocol.";
  }
  const rule = protocolRules.find(([vendor, protocol]) => vendor === config.provider && protocol !== config.protocol)?.[2];
  if (rule) {
    return rule;
  }
  return config.protocol !== "mock" && config.apiKey.length === 0 ? `${config.provider} provider is selected, but apiKey is empty.` : undefined;
};

export const providerConfigSchema = Schema.Struct(providerConfigFields).check(Schema.makeFilter(validateProviderConfig));

export type ProviderConfig = ProviderConfigShape;

export interface TextAdapterOptions {
  readonly sessionId?: string;
}

export interface ListOpenCodeModelsInput {
  readonly baseUrl?: string;
  readonly signal?: AbortSignal;
}

export type ProviderServiceError = ProviderError | ProviderTimeoutError | ProviderRateLimitError | ValidationError;

type AIConfig = OpenAICompatibleConfig;
type AIMessage = OpenAICompatibleMessage;
type ChatOptions = OpenAICompatibleChatOptions;

const OPENAI_COMPATIBLE_PROVIDER = "openai-compatible";
const OPENCODE_PROVIDER = "opencode";
export const OPENCODE_CLIENT_NAME = "neobuni";
const OPENCODE_USER_AGENT = `${OPENCODE_CLIENT_NAME}/1.0`;
const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const OPENCODE_OPENAI_PATH_SUFFIX = "/openai/v1";

const DEFAULT_REQUEST_OPTIONS = {
  timeoutMs: 30_000,
  maxRetries: 3,
  baseDelayMs: 250,
  maxDelayMs: 10_000,
} as const;

const embeddingResponseSchema = Schema.Struct({
  data: Schema.optional(Schema.Array(Schema.Struct({ embedding: Schema.optional(Schema.Array(Schema.Number)) }))),
});

const messageContentSchema = Schema.Struct({
  content: Schema.optional(Schema.Unknown),
});

const chatCompletionResponseSchema = Schema.Struct({
  choices: Schema.optional(Schema.Array(Schema.Struct({ message: Schema.optional(messageContentSchema) }))),
});

export const openCodeModelListSchema = Schema.Struct({
  data: Schema.Array(Schema.Struct({ id: Schema.Trim.check(Schema.isMinLength(1)) })),
});

const decodeConfig =
  <S extends Schema.ConstraintDecoder<unknown>>(schema: S) =>
  (input: unknown): Effect.Effect<S["Type"], ValidationError> =>
    Schema.decodeUnknownEffect(schema)(input).pipe(Effect.mapError((e) => new ValidationError({ message: e.message, issues: e.issue })));

const parseOpenAICompatibleConfig = decodeConfig(openAICompatibleConfigSchema);
const parseProviderConfig = decodeConfig(providerConfigSchema);

const openAIBaseUrl = (baseUrl?: string): string => (baseUrl?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, "");

const contentPartText = (part: unknown): string => {
  if (typeof part === "string") {
    return part;
  }
  return part && typeof part === "object" && "text" in part && typeof part.text === "string" ? part.text : "";
};

const readMessageContent = (value: unknown): string => {
  if (typeof value === "string") {
    return value;
  }
  return Array.isArray(value) ? value.map(contentPartText).join("") : "";
};

export const buildOpenCodeHeaders = (input: { sessionId: string }) => ({
  "User-Agent": OPENCODE_USER_AGENT,
  "x-opencode-session": input.sessionId,
});

export const resolveOpenCodeModelsUrl = (baseUrl?: string): string => {
  const normalized = (baseUrl?.trim() || OPENCODE_DEFAULT_BASE_URL).replace(/\/+$/, "");
  const inferenceRoot = normalized.endsWith(OPENCODE_OPENAI_PATH_SUFFIX) ? normalized.slice(0, -OPENCODE_OPENAI_PATH_SUFFIX.length) : normalized;

  return `${inferenceRoot}/v1/models`;
};

const resolveSessionId = (sessionId?: string): string => {
  const trimmed = sessionId?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : `${OPENCODE_CLIENT_NAME}-${crypto.randomUUID()}`;
};

const buildAdapter = (config: ProviderConfig, options: TextAdapterOptions): AnyTextAdapter => {
  const { model, apiKey, baseUrl, provider, protocol } = config;
  if (protocol === "anthropic") {
    if (provider === "deepseek") {
      return createDeepSeekAnthropicAdapter({ model, apiKey, baseUrl });
    }
    return createAnthropicChat(model as never, apiKey, baseUrl ? { baseURL: baseUrl } : undefined) as unknown as AnyTextAdapter;
  }
  if (provider === "openrouter") {
    return createOpenRouterText(model as never, apiKey, baseUrl ? { serverURL: baseUrl } : undefined) as unknown as AnyTextAdapter;
  }
  if (provider === "opencode") {
    return createOpenaiChatCompletions(model as never, apiKey, {
      baseURL: baseUrl || OPENCODE_DEFAULT_BASE_URL,
      defaultHeaders: buildOpenCodeHeaders({
        sessionId: resolveSessionId(options.sessionId),
      }),
    }) as unknown as AnyTextAdapter;
  }
  return createOpenaiChat(model as OpenAIChatModel, apiKey, baseUrl ? { baseURL: baseUrl } : undefined);
};

export const createServerTextAdapter = Effect.fn("createServerTextAdapter")(function* (config: ProviderConfig, options: TextAdapterOptions = {}) {
  const parsed = yield* parseProviderConfig(config);
  if (!parsed.enabled || parsed.protocol === "mock") {
    return createMockTextAdapter();
  }
  return yield* Effect.try({
    try: () => buildAdapter(parsed, options),
    catch: (cause) =>
      new ProviderError({
        provider: parsed.provider,
        operation: "createTextAdapter",
        message: cause instanceof Error ? cause.message : "Failed to create text adapter",
        retryable: false,
        cause,
      }),
  });
});

const isTemperatureRejection = (error: ProviderError): boolean =>
  error.status === 400 && error.cause instanceof HttpStatusError && /temperature/i.test(error.cause.body ?? error.cause.message);

export class ProviderService extends Context.Service<
  ProviderService,
  {
    readonly createEmbedding: (config: AIConfig, input: string) => Effect.Effect<number[], ProviderServiceError>;
    readonly createChatCompletion: (config: AIConfig, messages: readonly AIMessage[], options?: ChatOptions) => Effect.Effect<string, ProviderServiceError>;
    readonly listOpenCodeModels: (input?: ListOpenCodeModelsInput) => Effect.Effect<string[], ProviderServiceError>;
    readonly createTextAdapter: (config: ProviderConfig, options?: TextAdapterOptions) => Effect.Effect<AnyTextAdapter, ProviderServiceError>;
  }
>()("@neobuni/server/ProviderService") {
  static readonly layer: Layer.Layer<ProviderService, never, HttpClient> = Layer.effect(
    ProviderService,
    Effect.gen(function* () {
      const http = yield* HttpClient;
      const send = <S extends Schema.Top>(operation: string, provider: string, schema: S, url: string, init: RequestInit) =>
        http.json(schema, url, init, { ...DEFAULT_REQUEST_OPTIONS, operation }).pipe(Effect.mapError(toProviderError(provider, operation)));
      const openAISend = <S extends Schema.Top>(config: AIConfig, operation: string, schema: S, path: string, body: unknown, signal?: AbortSignal) =>
        send(operation, OPENAI_COMPATIBLE_PROVIDER, schema, `${openAIBaseUrl(config.baseUrl)}${path}`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${config.apiKey}`,
            "Content-Type": "application/json",
            ...config.headers,
          },
          body: JSON.stringify(body),
          ...(signal ? { signal } : {}),
        });
      const createEmbedding = Effect.fn("ProviderService.createEmbedding")(function* (config: AIConfig, input: string) {
        const parsed = yield* parseOpenAICompatibleConfig(config);
        const response = yield* openAISend(parsed, "createEmbedding", embeddingResponseSchema, "/embeddings", {
          model: parsed.model,
          input,
          encoding_format: "float",
          ...(parsed.dimensions === undefined ? {} : { dimensions: parsed.dimensions }),
        });
        const embedding = response.data?.[0]?.embedding;
        if (!embedding) {
          return yield* new ProviderError({
            provider: OPENAI_COMPATIBLE_PROVIDER,
            operation: "createEmbedding",
            message: "No embedding returned from OpenAI-compatible API",
            retryable: false,
          });
        }
        return [...embedding];
      });
      const createChatCompletion = Effect.fn("ProviderService.createChatCompletion")(function* (
        config: AIConfig,
        messages: readonly AIMessage[],
        options?: ChatOptions
      ) {
        const parsed = yield* parseOpenAICompatibleConfig(config);
        const complete = (includeTemperature: boolean) =>
          openAISend(
            parsed,
            "createChatCompletion",
            chatCompletionResponseSchema,
            "/chat/completions",
            {
              model: parsed.model,
              messages,
              ...(includeTemperature ? { temperature: options?.temperature ?? 0 } : {}),
              stream: options?.stream ?? false,
              ...(options?.maxTokens === undefined ? {} : { max_tokens: options.maxTokens }),
            },
            options?.signal
          );
        const response = yield* complete(true).pipe(
          Effect.catchTag("ProviderError", (error) => (isTemperatureRejection(error) ? complete(false) : Effect.fail(error)))
        );
        return readMessageContent(response.choices?.[0]?.message?.content);
      });
      const listOpenCodeModels = Effect.fn("ProviderService.listOpenCodeModels")(function* (input?: ListOpenCodeModelsInput) {
        const response = yield* send("listOpenCodeModels", OPENCODE_PROVIDER, openCodeModelListSchema, resolveOpenCodeModelsUrl(input?.baseUrl), {
          headers: { "User-Agent": OPENCODE_USER_AGENT },
          ...(input?.signal ? { signal: input.signal } : {}),
        });
        return [...new Set(response.data.map((entry) => entry.id))].sort();
      });
      return ProviderService.of({
        createChatCompletion,
        createEmbedding,
        createTextAdapter: createServerTextAdapter,
        listOpenCodeModels,
      });
    })
  );

  static readonly layerTest = (handler: Parameters<typeof HttpClient.layerTest>[0]): Layer.Layer<ProviderService> =>
    ProviderService.layer.pipe(Layer.provide(HttpClient.layerTest(handler)));
}
