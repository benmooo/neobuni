import { HttpStatusError, ProviderError, ProviderRateLimitError, type ProviderTimeoutError } from "@neobuni/contracts";
import { Effect, Option, Schema } from "effect";

import { type HttpClientShape, toProviderError } from "../../effect/http";
import { decodeWith, unknownToFiniteNumberOrNull, unknownToIsoDateStringOrNull, unknownToStringOrNull, unknownToTrimmedStringOrNull } from "../internal";
import type { WebPageResult, WebSearchResult, WebSearchResultItem } from "./types";

const DEFAULT_DEEPSEEK_BASE_URL = "https://api.deepseek.com";
const DEFAULT_SEARCH_TIMEOUT_MS = 12_000;
const DEFAULT_FETCH_TIMEOUT_MS = 25_000;
const DEFAULT_SEARCH_COUNT = 10;
const MAX_RETRIES = 3;

type DeepSeekErrorCode = "blocked" | "insufficient_balance" | "invalid_input" | "not_found" | "rate_limited" | "timeout" | "unauthorized" | "upstream";

const searchItemSchema = Schema.Struct({
  title: Schema.Trim.check(Schema.isMinLength(1)),
  url: Schema.Trim.check(Schema.isMinLength(1)),
  site_name: unknownToTrimmedStringOrNull,
  date: unknownToIsoDateStringOrNull,
  rerank_score: unknownToFiniteNumberOrNull,
  authority: unknownToFiniteNumberOrNull,
  snippet: unknownToTrimmedStringOrNull,
  summary: unknownToTrimmedStringOrNull,
});
const searchResponseSchema = Schema.Struct({ results: Schema.optional(Schema.Unknown) });
const pageResponseSchema = Schema.Struct({
  content: unknownToStringOrNull,
  title: unknownToTrimmedStringOrNull,
});

const normalizeBaseUrl = (value: string | undefined): string => {
  const trimmed = value?.trim();
  return trimmed ? trimmed.replace(/\/+$/, "") : DEFAULT_DEEPSEEK_BASE_URL;
};

const clampCount = (value: number | undefined): number => {
  if (value === undefined || !Number.isFinite(value)) {
    return DEFAULT_SEARCH_COUNT;
  }
  return Math.min(50, Math.max(1, Math.trunc(value)));
};

const STATUS_LABELS: Record<number, string> = {
  400: "rejected the request",
  401: "key rejected",
  402: "balance exhausted",
  403: "refused the request",
  404: "returned no usable content",
  413: "rejected the request",
};

const errorForStatus = (status: number, body: string, operation = "deepseek.request"): ProviderError | ProviderRateLimitError => {
  const detail = body.slice(0, 200);
  if (status === 429) {
    return new ProviderRateLimitError({
      provider: "deepseek",
      operation,
      message: `DeepSeek rate limited the request (429): ${detail}`,
    });
  }
  const label = STATUS_LABELS[status];
  if (label) {
    return new ProviderError({
      provider: "deepseek",
      operation,
      message: `DeepSeek ${label} (${status}): ${detail}`,
      status,
      retryable: false,
    });
  }
  return new ProviderError({
    provider: "deepseek",
    operation,
    message: `DeepSeek request failed (${status}): ${detail}`,
    status,
    retryable: status >= 500 || status === 408,
  });
};

const mapSearchItems = (results: unknown): WebSearchResultItem[] => {
  const entries = Option.getOrElse(Schema.decodeUnknownOption(Schema.Array(Schema.Unknown))(results), () => [] as unknown[]);
  return entries.flatMap((entry, index) => {
    const decoded = decodeWith(searchItemSchema, entry);
    if (Option.isNone(decoded)) {
      return [];
    }
    const item = decoded.value;
    return [
      {
        authority: item.authority,
        publishedAt: item.date,
        rank: index + 1,
        rerankScore: item.rerank_score,
        snippet: item.snippet,
        sourceName: item.site_name,
        summary: item.summary,
        title: item.title,
        url: item.url,
      },
    ];
  });
};

type DeepSeekRequestError = ProviderError | ProviderRateLimitError | ProviderTimeoutError;

const requestDeepSeek = <S extends Schema.Top>(input: {
  http: HttpClientShape;
  schema: S;
  apiKey: string;
  baseUrl?: string;
  path: string;
  body: Record<string, unknown>;
  operation: string;
  timeoutMs: number;
  signal?: AbortSignal;
}): Effect.Effect<S["Type"], DeepSeekRequestError, S["DecodingServices"]> => {
  if (input.apiKey.length === 0) {
    return Effect.fail(
      new ProviderError({
        provider: "deepseek",
        operation: input.operation,
        message: "DeepSeek API key is not configured.",
        retryable: false,
      })
    );
  }
  return input.http
    .json(
      input.schema,
      `${normalizeBaseUrl(input.baseUrl)}${input.path}`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${input.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(input.body),
        signal: input.signal,
      },
      { operation: input.operation, timeoutMs: input.timeoutMs, maxRetries: MAX_RETRIES }
    )
    .pipe(
      Effect.mapError(
        (error): DeepSeekRequestError =>
          error instanceof HttpStatusError
            ? errorForStatus(error.status, error.body ?? "", input.operation)
            : toProviderError("deepseek", input.operation)(error)
      )
    );
};

const searchDeepSeek = (
  http: HttpClientShape,
  input: {
    apiKey: string;
    baseUrl?: string;
    count?: number;
    needContent?: boolean;
    oriQuestion?: string;
    query: string;
    signal?: AbortSignal;
    timeoutMs?: number;
  }
): Effect.Effect<WebSearchResult<"deepseek">, DeepSeekRequestError> =>
  Effect.gen(function* () {
    const payload = yield* requestDeepSeek({
      http,
      schema: searchResponseSchema,
      apiKey: input.apiKey,
      baseUrl: input.baseUrl,
      path: "/v1/tools/search",
      body: {
        count: clampCount(input.count),
        ...(input.needContent ? { need_content: true } : {}),
        ...(input.oriQuestion ? { ori_question: input.oriQuestion } : {}),
        query: input.query,
      },
      operation: "deepseek.search",
      timeoutMs: input.timeoutMs ?? DEFAULT_SEARCH_TIMEOUT_MS,
      signal: input.signal,
    });
    return { items: mapSearchItems(payload.results), provider: "deepseek", query: input.query };
  });

const fetchDeepSeekPage = (
  http: HttpClientShape,
  input: {
    apiKey: string;
    baseUrl?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
    url: string;
  }
): Effect.Effect<WebPageResult<"deepseek">, DeepSeekRequestError> =>
  Effect.gen(function* () {
    const payload = yield* requestDeepSeek({
      http,
      schema: pageResponseSchema,
      apiKey: input.apiKey,
      baseUrl: input.baseUrl,
      path: "/v1/tools/fetch",
      body: { url: input.url },
      operation: "deepseek.fetchPage",
      timeoutMs: input.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS,
      signal: input.signal,
    });
    const markdown = payload.content ?? "";
    if (markdown.trim().length === 0) {
      return yield* Effect.fail(
        new ProviderError({
          provider: "deepseek",
          operation: "deepseek.fetchPage",
          message: "DeepSeek returned an empty page body.",
          retryable: false,
        })
      );
    }
    return {
      document: {
        byline: null,
        excerpt: null,
        extractionMethod: "provider",
        fetchedAt: new Date().toISOString(),
        finalUrl: input.url,
        language: null,
        markdown,
        plainText: markdown,
        publishedAt: null,
        siteName: null,
        statusCode: 200,
        title: payload.title,
        url: input.url,
        warnings: [],
      },
      provider: "deepseek",
    };
  });

export type { DeepSeekErrorCode, DeepSeekRequestError };
export {
  clampCount,
  DEFAULT_DEEPSEEK_BASE_URL,
  DEFAULT_FETCH_TIMEOUT_MS,
  DEFAULT_SEARCH_TIMEOUT_MS,
  errorForStatus,
  fetchDeepSeekPage,
  mapSearchItems,
  normalizeBaseUrl,
  searchDeepSeek,
};
