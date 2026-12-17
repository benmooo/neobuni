import { ProviderError } from "@neobuni/contracts";
import { Database, getMemoryReasoningProviderConfig, getWebSearchProviderConfig } from "@neobuni/db";
import { Context, Effect, Layer } from "effect";

import { HttpClient, type HttpClientShape } from "../../effect/http";
import { provideDatabase } from "../internal";
import { DEFAULT_DEEPSEEK_BASE_URL, type DeepSeekRequestError, fetchDeepSeekPage, searchDeepSeek } from "./deepseek-search";
import type { WebPageResult, WebSearchResult } from "./types";

interface ResolvedDeepSeekProvider {
  apiKey: string;
  baseUrl: string;
  kind: "deepseek";
}
type ResolvedWebProvider = ResolvedDeepSeekProvider;
type WebSearchServiceError = DeepSeekRequestError | ProviderError;
interface WebSearchInput {
  count?: number;
  needContent?: boolean;
  oriQuestion?: string;
  profileId?: string;
  provider?: ResolvedWebProvider;
  query: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}
interface FetchWebPageInput {
  profileId?: string;
  provider?: ResolvedWebProvider;
  signal?: AbortSignal;
  timeoutMs?: number;
  url: string;
}
interface WebSearchServiceShape {
  fetchPage: (input: FetchWebPageInput) => Effect.Effect<WebPageResult, WebSearchServiceError>;
  requireProvider: (profileId: string) => Effect.Effect<ResolvedWebProvider, ProviderError>;
  resolveProvider: (profileId: string) => Effect.Effect<ResolvedWebProvider | null>;
  search: (input: WebSearchInput) => Effect.Effect<WebSearchResult, WebSearchServiceError>;
}

const NOT_CONFIGURED_MESSAGE = "No web search provider configured. Set a DeepSeek API key in Settings → 模型与记忆 → 联网搜索.";

const isDeepSeekHost = (baseUrl: string): boolean => {
  try {
    return new URL(baseUrl).hostname.endsWith("deepseek.com");
  } catch {
    return false;
  }
};

const notConfiguredError = () =>
  new ProviderError({
    provider: "web",
    operation: "resolveProvider",
    message: NOT_CONFIGURED_MESSAGE,
    retryable: false,
  });

const resolveFromConfigs = (
  webSearch: { apiKey: string; baseUrl: string; enabled: boolean; provider: string } | null,
  reasoning: { apiKey: string; baseUrl: string; provider: string } | null
): ResolvedWebProvider | null => {
  if (webSearch) {
    const apiKey = webSearch.apiKey.trim();
    if (!webSearch.enabled || apiKey.length === 0 || webSearch.provider !== "deepseek") {
      return null;
    }
    const baseUrl = webSearch.baseUrl.trim();
    return { apiKey, baseUrl: baseUrl || DEFAULT_DEEPSEEK_BASE_URL, kind: "deepseek" };
  }
  const apiKey = reasoning?.apiKey?.trim() ?? "";
  const baseUrl = reasoning?.baseUrl?.trim() ?? "";
  if (apiKey.length > 0 && (reasoning?.provider === "deepseek" || isDeepSeekHost(baseUrl || DEFAULT_DEEPSEEK_BASE_URL))) {
    return { apiKey, baseUrl: baseUrl || DEFAULT_DEEPSEEK_BASE_URL, kind: "deepseek" };
  }
  return null;
};

const makeWebSearchService = (database: Database["Service"], http: HttpClientShape) =>
  Effect.gen(function* () {
    const runDb = provideDatabase(database);

    const resolveProvider = Effect.fnUntraced(function* (profileId: string) {
      const onLookupError = (label: string) => (error: unknown) => Effect.logWarning(`Failed to load ${label}`, error).pipe(Effect.as(null));
      const webSearch = yield* runDb(getWebSearchProviderConfig(profileId)).pipe(
        Effect.catchTags({
          ConflictError: onLookupError("web search provider config"),
          DbError: onLookupError("web search provider config"),
        })
      );
      if (webSearch) {
        return resolveFromConfigs(
          {
            apiKey: webSearch.apiKey,
            baseUrl: webSearch.baseUrl,
            enabled: webSearch.enabled,
            provider: webSearch.provider,
          },
          null
        );
      }
      const reasoning = yield* runDb(getMemoryReasoningProviderConfig(profileId)).pipe(
        Effect.catchTags({
          ConflictError: onLookupError("memory reasoning provider config"),
          DbError: onLookupError("memory reasoning provider config"),
        })
      );
      return resolveFromConfigs(null, reasoning);
    });

    const requireProvider = Effect.fnUntraced(function* (profileId: string) {
      const provider = yield* resolveProvider(profileId);
      return provider ?? (yield* Effect.fail(notConfiguredError()));
    });

    const resolveInputProvider = (input: { profileId?: string; provider?: ResolvedWebProvider }) =>
      input.provider ? Effect.succeed(input.provider) : input.profileId ? requireProvider(input.profileId) : Effect.fail(notConfiguredError());

    const search = Effect.fnUntraced(function* (input: WebSearchInput) {
      const provider = yield* resolveInputProvider(input);
      return yield* searchDeepSeek(http, {
        apiKey: provider.apiKey,
        baseUrl: provider.baseUrl,
        count: input.count,
        needContent: input.needContent ?? false,
        oriQuestion: input.oriQuestion,
        query: input.query,
        signal: input.signal,
        timeoutMs: input.timeoutMs,
      });
    });

    const fetchPage = Effect.fnUntraced(function* (input: FetchWebPageInput) {
      const provider = yield* resolveInputProvider(input);
      return yield* fetchDeepSeekPage(http, {
        apiKey: provider.apiKey,
        baseUrl: provider.baseUrl,
        signal: input.signal,
        timeoutMs: input.timeoutMs,
        url: input.url,
      });
    });

    return WebSearchService.of({ fetchPage, requireProvider, resolveProvider, search });
  });

export class WebSearchService extends Context.Service<WebSearchService, WebSearchServiceShape>()("@neobuni/server/integrations/WebSearchService") {
  static readonly layer: Layer.Layer<WebSearchService, never, Database | HttpClient> = Layer.effect(
    WebSearchService,
    Effect.gen(function* () {
      return yield* makeWebSearchService(yield* Database, yield* HttpClient);
    })
  );
}

export type { FetchWebPageInput, ResolvedDeepSeekProvider, ResolvedWebProvider, WebSearchInput, WebSearchServiceError, WebSearchServiceShape };
export { isDeepSeekHost, resolveFromConfigs };
