import { describe, expect, it } from "@effect/vitest";
import { HttpStatusError } from "@neobuni/contracts";
import { Effect } from "effect";

import { HttpClient } from "../../effect/http";
import { errorForStatus, fetchDeepSeekPage, mapSearchItems, normalizeBaseUrl, searchDeepSeek } from "./deepseek-search";

interface CapturedRequest {
  body: Record<string, unknown>;
  headers: Record<string, string>;
  maxRetries?: number;
  timeoutMs?: number;
  url: string;
}

const captureHttp = (respond: () => Response, captured: CapturedRequest[]) =>
  HttpClient.layerTest({
    request: (input, init, options) => {
      captured.push({
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        headers: init?.headers as Record<string, string>,
        url: String(input),
        timeoutMs: options?.timeoutMs,
        maxRetries: options?.maxRetries,
      });
      return Effect.succeed(respond());
    },
  });

const jsonResponse = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), {
    headers: { "content-type": "application/json" },
    status,
  });

describe("deepseek helpers", () => {
  it.effect("normalizes base urls and clamps search counts", () =>
    Effect.sync(() => {
      expect(normalizeBaseUrl(undefined)).toBe("https://api.deepseek.com");
      expect(normalizeBaseUrl("")).toBe("https://api.deepseek.com");
      expect(normalizeBaseUrl("https://proxy.example.com/v1/")).toBe("https://proxy.example.com/v1");
    })
  );

  it.effect("maps upstream statuses onto typed provider errors", () =>
    Effect.sync(() => {
      const badRequest = errorForStatus(400, "");
      expect(badRequest).toMatchObject({ _tag: "ProviderError", status: 400 });
      expect(errorForStatus(401, "")).toMatchObject({
        _tag: "ProviderError",
        status: 401,
        retryable: false,
        message: "DeepSeek key rejected (401): ",
      });
      expect(errorForStatus(402, "")).toMatchObject({
        status: 402,
        retryable: false,
      });
      expect(errorForStatus(403, "")).toMatchObject({ status: 403 });
      expect(errorForStatus(404, "")).toMatchObject({ status: 404 });
      expect(errorForStatus(429, "")).toMatchObject({
        _tag: "ProviderRateLimitError",
      });
      expect(errorForStatus(503, "")).toMatchObject({
        status: 503,
        retryable: true,
      });
      expect(errorForStatus(502, JSON.stringify({ error: "boom" })).message).toContain("boom");
    })
  );

  it.effect("maps DeepSeek results into ranked web search items", () =>
    Effect.sync(() => {
      const items = mapSearchItems([
        {
          title: "质量属性战术",
          url: "https://example.com/a",
          site_name: "Example",
          date: "2026-03-01",
          rerank_score: 2.4,
          authority: 3,
          summary: "关于质量属性战术的总结。",
        },
        { title: "missing url" },
        {
          url: "https://example.com/b",
          title: "B",
          rerank_score: null,
          authority: null,
        },
      ]);
      expect(items).toHaveLength(2);
      expect(items[0]).toEqual({
        authority: 3,
        publishedAt: "2026-03-01T00:00:00.000Z",
        rank: 1,
        rerankScore: 2.4,
        snippet: null,
        sourceName: "Example",
        summary: "关于质量属性战术的总结。",
        title: "质量属性战术",
        url: "https://example.com/a",
      });
      expect(items[1]?.rank).toBe(3);
      expect(items[1]?.rerankScore).toBeNull();
      expect(mapSearchItems(undefined)).toEqual([]);
      expect(mapSearchItems({ results: [] })).toEqual([]);
    })
  );
});

describe("searchDeepSeek", () => {
  it.effect("posts the query with operators and optional flags", () => {
    const captured: CapturedRequest[] = [];
    return Effect.gen(function* () {
      const http = yield* HttpClient;
      const result = yield* searchDeepSeek(http, {
        apiKey: "sk_test",
        count: 5,
        needContent: true,
        oriQuestion: "案例题怎么准备",
        query: 'site:ruankao.org.cn "质量属性" after:2025-01-01',
      });
      expect(result.provider).toBe("deepseek");
      expect(result.query).toBe('site:ruankao.org.cn "质量属性" after:2025-01-01');
      expect(captured).toHaveLength(1);
      expect(captured[0]).toMatchObject({
        url: "https://api.deepseek.com/v1/tools/search",
        timeoutMs: 12_000,
        maxRetries: 3,
      });
      expect(captured[0]?.headers.Authorization).toBe("Bearer sk_test");
      expect(captured[0]?.body).toEqual({
        count: 5,
        need_content: true,
        ori_question: "案例题怎么准备",
        query: 'site:ruankao.org.cn "质量属性" after:2025-01-01',
      });
    }).pipe(Effect.provide(captureHttp(() => jsonResponse({ results: [] }), captured)));
  });

  it.effect("clamps the result count into the documented range", () => {
    const captured: CapturedRequest[] = [];
    return Effect.gen(function* () {
      const http = yield* HttpClient;
      yield* searchDeepSeek(http, { apiKey: "sk_test", count: 99, query: "q" });
      expect(captured[0]?.body).toMatchObject({ count: 50 });
      expect("need_content" in (captured[0]?.body ?? {})).toBe(false);
    }).pipe(Effect.provide(captureHttp(() => jsonResponse({}), captured)));
  });

  it.effect("requires an api key before any request is attempted", () =>
    Effect.gen(function* () {
      const http = yield* HttpClient;
      const error = yield* searchDeepSeek(http, {
        apiKey: "",
        query: "q",
      }).pipe(Effect.flip);
      expect(error).toMatchObject({
        _tag: "ProviderError",
        message: "DeepSeek API key is not configured.",
      });
    }).pipe(
      Effect.provide(
        HttpClient.layerTest({
          request: () => Effect.die("unexpected HTTP request"),
        })
      )
    )
  );

  it.effect("maps upstream failure statuses onto typed errors", () =>
    Effect.gen(function* () {
      const http = yield* HttpClient;
      const error = yield* searchDeepSeek(http, {
        apiKey: "sk_test",
        query: "q",
      }).pipe(Effect.flip);
      expect(error).toMatchObject({
        _tag: "ProviderError",
        status: 402,
        retryable: false,
      });
    }).pipe(
      Effect.provide(
        HttpClient.layerTest({
          request: () =>
            Effect.fail(
              new HttpStatusError({
                operation: "deepseek.search",
                status: 402,
                message: "Request failed with status 402",
                body: "quota exceeded",
                retryable: false,
              })
            ),
        })
      )
    )
  );
});

describe("fetchDeepSeekPage", () => {
  it.effect("returns the extracted page document", () => {
    const captured: CapturedRequest[] = [];
    return Effect.gen(function* () {
      const http = yield* HttpClient;
      const page = yield* fetchDeepSeekPage(http, {
        apiKey: "sk_test",
        url: "https://example.com/post",
      });
      expect(captured[0]?.url).toBe("https://api.deepseek.com/v1/tools/fetch");
      expect(captured[0]?.body).toEqual({ url: "https://example.com/post" });
      expect(page.provider).toBe("deepseek");
      expect(page.document).toMatchObject({
        extractionMethod: "provider",
        markdown: "# 正文\n\n内容",
        plainText: "# 正文\n\n内容",
        title: "帖子",
        url: "https://example.com/post",
      });
    }).pipe(Effect.provide(captureHttp(() => jsonResponse({ title: "帖子", content: "# 正文\n\n内容" }), captured)));
  });

  it.effect("fails with a typed error when the upstream body is empty", () =>
    Effect.gen(function* () {
      const http = yield* HttpClient;
      const error = yield* fetchDeepSeekPage(http, {
        apiKey: "sk_test",
        url: "https://example.com/gone",
      }).pipe(Effect.flip);
      expect(error).toMatchObject({
        _tag: "ProviderError",
        message: "DeepSeek returned an empty page body.",
      });
    }).pipe(Effect.provide(captureHttp(() => jsonResponse({ content: "  " }), [])))
  );
});
