import type {
  IntegrationError,
  IntegrationTimeoutError,
  NewsBrief,
  NewsBriefId,
  NewsHeadline,
  NewsSource,
  NewsSourceFetchResult,
  NewsSourceId,
} from "@neobuni/contracts";
import { Context, Effect, Layer, Option, Schema } from "effect";

import { HttpClient, type HttpClientShape } from "../../effect/http";
import {
  decodeWith,
  failIntegration,
  requestIntegrationJson,
  trimmedNonEmptyString,
  unknownToIsoDateStringOrNull,
  unknownToTrimmedStringOrNull,
} from "../internal";
import { type GetNewsBriefResult, getLatestUpdatedTime, interleaveHeadlines, listBriefSourceCatalog } from "./news-briefs";
import { getNewsBriefById, getNewsSourceById, getNewsSourceDisplayName, listAllNewsSources } from "./newsnow-catalog";
import { type NewsNowDoctorResult, type NewsNowDoctorSummary, runWithConcurrency } from "./newsnow-doctor";

interface NewsNowConfig {
  readonly baseUrl: string;
  readonly maxRetries?: number;
  readonly timeoutMs: number;
}
interface NewsNowSourcePayload {
  items: NewsHeadline[];
  provider: "newsnow";
  sourceId: NewsSourceId;
  sourceName: string;
  updatedTime: string | null;
}
interface FetchNewsNowSourceInput {
  count?: number;
  signal?: AbortSignal;
  sourceId: NewsSourceId;
  timeoutMs?: number;
}
interface GetNewsBriefInput {
  briefId: NewsBriefId;
  countPerSource?: number;
  maxItems?: number;
  signal?: AbortSignal;
}
interface NewsServiceShape {
  doctor: (input?: { concurrency?: number }) => Effect.Effect<NewsNowDoctorSummary>;
  fetchSource: (input: FetchNewsNowSourceInput) => Effect.Effect<NewsNowSourcePayload, IntegrationError | IntegrationTimeoutError>;
  getNewsBrief: (input: GetNewsBriefInput) => Effect.Effect<GetNewsBriefResult, IntegrationError>;
  listBriefSourceCatalog: (brief: NewsBrief) => Effect.Effect<NewsSource[]>;
}

const DEFAULT_NEWSNOW_BASE_URL = "https://newsnow.busiyi.world";
const DEFAULT_NEWSNOW_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_RETRIES = 3;
const BRIEF_FETCH_CONCURRENCY = 4;
const normalizeBaseUrl = (value: string) => value.trim().replace(/\/+$/, "");
const toPositiveInt = (value: string | undefined, fallback: number) => {
  const parsed = value ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : fallback;
};
const readNewsNowConfig = (env: NodeJS.ProcessEnv = process.env): NewsNowConfig => ({
  baseUrl: normalizeBaseUrl(env.NEOBUNI_NEWSNOW_BASE_URL?.trim() || DEFAULT_NEWSNOW_BASE_URL),
  timeoutMs: toPositiveInt(env.NEOBUNI_NEWS_TIMEOUT_MS, DEFAULT_NEWSNOW_TIMEOUT_MS),
  maxRetries: DEFAULT_MAX_RETRIES,
});

const newsNowResponseSchema = Schema.Struct({
  items: Schema.optional(Schema.Unknown),
  name: unknownToTrimmedStringOrNull,
  title: unknownToTrimmedStringOrNull,
  updatedTime: unknownToIsoDateStringOrNull,
});
const newsNowItemSchema = Schema.Struct({
  mobileUrl: unknownToTrimmedStringOrNull,
  pubDate: unknownToIsoDateStringOrNull,
  title: trimmedNonEmptyString,
  url: trimmedNonEmptyString,
});

const normalizeNewsNowItems = (input: { sourceId: NewsSourceId; sourceName: string; items: unknown; count?: number }) => {
  const entries = Option.getOrElse(Schema.decodeUnknownOption(Schema.Array(Schema.Unknown))(input.items), () => [] as unknown[]);
  const normalized = entries.flatMap((entry, index) => {
    const decoded = decodeWith(newsNowItemSchema, entry);
    if (Option.isNone(decoded)) {
      return [];
    }
    const item = decoded.value;
    return [
      {
        rank: index + 1,
        sourceId: input.sourceId,
        sourceName: input.sourceName,
        title: item.title,
        url: item.url,
        mobileUrl: item.mobileUrl,
        publishedAt: item.pubDate,
      } satisfies NewsHeadline,
    ];
  });
  return input.count === undefined ? normalized : normalized.slice(0, input.count);
};

const fetchNewsNowSource = (http: HttpClientShape, config: NewsNowConfig, input: FetchNewsNowSourceInput) =>
  Effect.gen(function* () {
    const source = getNewsSourceById(input.sourceId);
    if (!source) {
      return yield* failIntegration("newsnow", "fetchSource", `Unknown NewsNow source: ${input.sourceId}`);
    }
    const payload = yield* requestIntegrationJson(
      http,
      newsNowResponseSchema,
      `${config.baseUrl}/api/s?id=${encodeURIComponent(input.sourceId)}`,
      { method: "GET", headers: { Accept: "application/json" }, signal: input.signal },
      "newsnow",
      "fetchSource",
      { timeoutMs: input.timeoutMs ?? config.timeoutMs, maxRetries: config.maxRetries ?? DEFAULT_MAX_RETRIES }
    );
    const sourceName = payload.title ?? payload.name ?? getNewsSourceDisplayName(source);
    return {
      provider: "newsnow" as const,
      sourceId: input.sourceId,
      sourceName,
      updatedTime: payload.updatedTime,
      items: normalizeNewsNowItems({ sourceId: input.sourceId, sourceName, items: payload.items, count: input.count }),
    } satisfies NewsNowSourcePayload;
  });

const makeNewsService = (http: HttpClientShape, config: NewsNowConfig) =>
  Effect.gen(function* () {
    const fetchSource = Effect.fnUntraced(function* (input: FetchNewsNowSourceInput) {
      return yield* fetchNewsNowSource(http, config, input);
    });

    const getNewsBrief = Effect.fnUntraced(function* (input: GetNewsBriefInput): Effect.fn.Return<GetNewsBriefResult, IntegrationError> {
      const brief = getNewsBriefById(input.briefId);
      if (!brief) {
        return yield* failIntegration("newsnow", "getNewsBrief", `Unknown news brief: ${input.briefId}`);
      }
      const settled = yield* Effect.forEach(
        brief.sourceIds,
        (sourceId) =>
          fetchSource({ sourceId, count: input.countPerSource ?? 4, signal: input.signal }).pipe(
            Effect.map((value) => ({ sourceId, ok: true as const, value })),
            Effect.catchTags({
              IntegrationError: (error) => Effect.succeed({ sourceId, ok: false as const, error }),
              IntegrationTimeoutError: (error) => Effect.succeed({ sourceId, ok: false as const, error }),
            })
          ),
        { concurrency: BRIEF_FETCH_CONCURRENCY }
      );
      const sources = settled.map((entry): NewsSourceFetchResult => {
        const source = getNewsSourceById(entry.sourceId);
        const fallbackName = source ? getNewsSourceDisplayName(source) : entry.sourceId;
        return entry.ok
          ? {
              sourceId: entry.sourceId,
              sourceName: entry.value.sourceName,
              status: "ok",
              updatedTime: entry.value.updatedTime,
              itemCount: entry.value.items.length,
              error: null,
            }
          : {
              sourceId: entry.sourceId,
              sourceName: fallbackName,
              status: "error",
              updatedTime: null,
              itemCount: 0,
              error: entry.error.message || "News source request failed.",
            };
      });
      const items = interleaveHeadlines(
        settled.flatMap((entry) => (entry.ok ? [entry.value.items] : [])),
        input.maxItems ?? 8
      );
      const failed = sources.filter((source) => source.status === "error");
      return {
        provider: "newsnow",
        briefId: brief.briefId,
        briefLabel: brief.label,
        updatedTime: getLatestUpdatedTime(sources),
        count: items.length,
        sourceCount: brief.sourceIds.length,
        items,
        sources,
        notes: [
          ...(failed.length > 0 ? [`Some sources were unavailable: ${failed.map((source) => source.sourceName).join(", ")}.`] : []),
          ...(items.length === 0 ? ["No headlines were returned from the configured sources."] : []),
        ],
      };
    });

    const doctor = Effect.fnUntraced(function* (input?: { concurrency?: number }) {
      const sources = listAllNewsSources();
      const results = yield* runWithConcurrency({
        items: sources,
        concurrency: input?.concurrency ?? 6,
        run: (source) =>
          fetchSource({ sourceId: source.sourceId, count: 1 }).pipe(
            Effect.map(
              (payload): NewsNowDoctorResult => ({
                sourceId: source.sourceId,
                sourceName: payload.sourceName,
                status: "ok",
                itemCount: payload.items.length,
                error: null,
              })
            ),
            Effect.catchTags({
              IntegrationError: (error) =>
                Effect.succeed({
                  sourceId: source.sourceId,
                  sourceName: source.sourceId,
                  status: "error",
                  itemCount: 0,
                  error: error.message,
                } satisfies NewsNowDoctorResult),
              IntegrationTimeoutError: (error) =>
                Effect.succeed({
                  sourceId: source.sourceId,
                  sourceName: source.sourceId,
                  status: "error",
                  itemCount: 0,
                  error: error.message,
                } satisfies NewsNowDoctorResult),
            })
          ),
      });
      return {
        sourceCount: sources.length,
        failedCount: results.filter((result) => result.status === "error").length,
        results,
      };
    });

    return NewsService.of({
      doctor,
      fetchSource,
      getNewsBrief,
      listBriefSourceCatalog: (brief) => Effect.succeed(listBriefSourceCatalog(brief)),
    });
  });

export class NewsService extends Context.Service<NewsService, NewsServiceShape>()("@neobuni/server/integrations/NewsService") {
  static readonly layerFromConfig = (config: NewsNowConfig): Layer.Layer<NewsService, never, HttpClient> =>
    Layer.effect(
      NewsService,
      Effect.gen(function* () {
        return yield* makeNewsService(yield* HttpClient, config);
      })
    );
  static readonly layer = Layer.effect(
    NewsService,
    Effect.gen(function* () {
      return yield* makeNewsService(yield* HttpClient, readNewsNowConfig());
    })
  );
}

export type { NewsNowDoctorSummary } from "./newsnow-doctor";
export type { FetchNewsNowSourceInput, GetNewsBriefInput, NewsNowConfig, NewsNowSourcePayload, NewsServiceShape };
export { DEFAULT_NEWSNOW_BASE_URL, DEFAULT_NEWSNOW_TIMEOUT_MS, normalizeBaseUrl, normalizeNewsNowItems, readNewsNowConfig };
