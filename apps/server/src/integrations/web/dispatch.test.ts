import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";

import { HttpClient } from "../../effect/http";
import { testDatabaseLayer } from "../test-support";
import { WebSearchService } from "./dispatch";

const jsonResponse = (payload: unknown) =>
  new Response(JSON.stringify(payload), {
    headers: { "Content-Type": "application/json" },
    status: 200,
  });

const deepseek = {
  apiKey: "sk-deepseek",
  baseUrl: "https://api.deepseek.com",
  kind: "deepseek" as const,
};

describe("WebSearchService dispatch", () => {
  it.effect("sends the resolved key to the DeepSeek search endpoint", () => {
    const calls: Array<{
      url: string;
      headers: Record<string, string>;
      body: Record<string, unknown>;
    }> = [];
    return Effect.gen(function* () {
      const web = yield* WebSearchService;
      yield* web.search({
        count: 5,
        provider: deepseek,
        query: "质量属性 site:zhihu.com",
      });
      expect(calls).toHaveLength(1);
      expect(calls[0]?.url).toBe("https://api.deepseek.com/v1/tools/search");
      expect(calls[0]?.headers.Authorization).toBe("Bearer sk-deepseek");
      expect(calls[0]?.body).toMatchObject({
        count: 5,
        query: "质量属性 site:zhihu.com",
      });
    }).pipe(
      Effect.provide(
        WebSearchService.layer.pipe(
          Layer.provide(
            HttpClient.layerTest({
              request: (input, init) => {
                calls.push({
                  url: String(input),
                  headers: init?.headers as Record<string, string>,
                  body: JSON.parse(String(init?.body)) as Record<string, unknown>,
                });
                return Effect.succeed(
                  jsonResponse({
                    results: [{ url: "https://example.com", title: "T" }],
                  })
                );
              },
            })
          ),
          Layer.provide(testDatabaseLayer())
        )
      )
    );
  });

  it.effect("fetches a page through the DeepSeek fetch endpoint", () => {
    const urls: string[] = [];
    return Effect.gen(function* () {
      const web = yield* WebSearchService;
      const page = yield* web.fetchPage({
        provider: deepseek,
        url: "https://example.com",
      });
      expect(urls).toEqual(["https://api.deepseek.com/v1/tools/fetch"]);
      expect(page.provider).toBe("deepseek");
      expect(page.document.title).toBe("标题");
    }).pipe(
      Effect.provide(
        WebSearchService.layer.pipe(
          Layer.provide(
            HttpClient.layerTest({
              request: (input) => {
                urls.push(String(input));
                return Effect.succeed(
                  jsonResponse({
                    content: "正文",
                    title: "标题",
                    url: "https://example.com",
                  })
                );
              },
            })
          ),
          Layer.provide(testDatabaseLayer())
        )
      )
    );
  });
});
