import { describe, expect, it } from "@effect/vitest";
import { HttpNetworkError } from "@neobuni/contracts";
import { Effect, Layer } from "effect";

import { HttpClient } from "../../effect/http";
import { interleaveHeadlines } from "./news-briefs";
import { type NewsNowConfig, NewsService } from "./newsnow";

const makeLayer = (config: NewsNowConfig, request: Parameters<typeof HttpClient.layerTest>[0]) =>
  NewsService.layerFromConfig(config).pipe(Layer.provide(HttpClient.layerTest(request)));

const config: NewsNowConfig = {
  baseUrl: "https://news.test",
  timeoutMs: 1000,
  maxRetries: 3,
};

describe("news briefs", () => {
  it.effect("interleaveHeadlines round-robins sources until the max item limit", () =>
    Effect.sync(() => {
      const result = interleaveHeadlines(
        [
          [
            {
              rank: 1,
              sourceId: "hackernews",
              sourceName: "Source A",
              title: "A1",
              url: "https://example.com/a1",
              mobileUrl: null,
              publishedAt: null,
            },
            {
              rank: 2,
              sourceId: "hackernews",
              sourceName: "Source A",
              title: "A2",
              url: "https://example.com/a2",
              mobileUrl: null,
              publishedAt: null,
            },
          ],
          [
            {
              rank: 1,
              sourceId: "producthunt",
              sourceName: "Source B",
              title: "B1",
              url: "https://example.com/b1",
              mobileUrl: null,
              publishedAt: null,
            },
          ],
        ],
        3
      );
      expect(result.map((item) => item.title)).toEqual(["A1", "B1", "A2"]);
    })
  );

  it.effect("merges source results and surfaces partial failures", () =>
    Effect.gen(function* () {
      const news = yield* NewsService;
      const result = yield* news.getNewsBrief({
        briefId: "ai",
        countPerSource: 2,
        maxItems: 4,
      });
      expect(result.briefId).toBe("ai");
      expect(result.sourceCount).toBe(4);
      expect(result.count).toBe(4);
      expect(result.items.map((item) => item.title)).toEqual(["hackernews-1", "producthunt-1", "juejin-1", "hackernews-2"]);
      expect(
        result.sources.some((source) => source.sourceId === "github-trending-today" && source.status === "error" && source.error?.includes("unavailable"))
      ).toBe(true);
      expect(result.notes[0]).toContain("GitHub Today");
    }).pipe(
      Effect.provide(
        makeLayer(config, {
          request: (input) => {
            const id = new URL(String(input)).searchParams.get("id");
            if (id === "github-trending-today") {
              return Effect.fail(
                new HttpNetworkError({
                  operation: "newsnow.fetchSource",
                  message: "GitHub trending unavailable",
                  retryable: false,
                })
              );
            }
            const sourceName = id === "hackernews" ? "Hacker News" : "Fallback";
            const payload = {
              title: sourceName,
              updatedTime: "2026-05-30T00:00:00.000Z",
              items: [
                {
                  title: `${id}-1`,
                  url: `https://example.com/${id}-1`,
                  pubDate: "2026-05-30T00:00:00.000Z",
                },
                {
                  title: `${id}-2`,
                  url: `https://example.com/${id}-2`,
                  pubDate: "2026-05-29T23:00:00.000Z",
                },
              ],
            };
            return Effect.succeed(
              new Response(JSON.stringify(payload), {
                status: 200,
                headers: { "Content-Type": "application/json" },
              })
            );
          },
        })
      )
    )
  );

  it.effect("passes the configured timeout and retry settings to HTTP", () => {
    const optionsSeen: Array<{ timeoutMs?: number; maxRetries?: number }> = [];
    return Effect.gen(function* () {
      const news = yield* NewsService;
      yield* news.fetchSource({ sourceId: "hackernews", count: 1 });
      expect(optionsSeen).toEqual([{ timeoutMs: 1234, maxRetries: 2 }]);
    }).pipe(
      Effect.provide(
        makeLayer(
          { baseUrl: "https://news.test", timeoutMs: 1234, maxRetries: 2 },
          {
            request: (_input, _init, options) => {
              optionsSeen.push({
                timeoutMs: options?.timeoutMs,
                maxRetries: options?.maxRetries,
              });
              return Effect.succeed(
                new Response(JSON.stringify({ title: "H", items: [] }), {
                  status: 200,
                  headers: { "Content-Type": "application/json" },
                })
              );
            },
          }
        )
      )
    );
  });

  it.live("maps timeouts to IntegrationTimeoutError", () =>
    Effect.gen(function* () {
      let attempts = 0;
      const hangingFetch = (async (_input: string, init?: RequestInit) => {
        attempts += 1;
        return await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
        });
      }) as typeof fetch;
      const layer = NewsService.layerFromConfig({
        baseUrl: "https://news.test",
        timeoutMs: 5,
        maxRetries: 0,
      }).pipe(Layer.provide(HttpClient.layerFromFetch(hangingFetch)));
      const error = yield* Effect.gen(function* () {
        const news = yield* NewsService;
        return yield* news.fetchSource({ sourceId: "hackernews" }).pipe(Effect.flip);
      }).pipe(Effect.provide(layer));
      expect(error._tag).toBe("IntegrationTimeoutError");
      expect(attempts).toBe(1);
    })
  );

  it.live("retries transient upstream failures", () =>
    Effect.gen(function* () {
      let attempts = 0;
      const flakyFetch = (async () => {
        attempts += 1;
        if (attempts === 1) {
          return new Response("temporary", { status: 500 });
        }
        return new Response(JSON.stringify({ title: "Recovered", items: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }) as unknown as typeof fetch;
      const layer = NewsService.layerFromConfig({
        baseUrl: "https://news.test",
        timeoutMs: 1000,
        maxRetries: 2,
      }).pipe(Layer.provide(HttpClient.layerFromFetch(flakyFetch)));
      const payload = yield* Effect.gen(function* () {
        const news = yield* NewsService;
        return yield* news.fetchSource({ sourceId: "hackernews" });
      }).pipe(Effect.provide(layer));
      expect(attempts).toBe(2);
      expect(payload.sourceName).toBe("Recovered");
    })
  );
});
