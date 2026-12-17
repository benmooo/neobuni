import { describe, expect, it } from "@effect/vitest";
import { ProviderError } from "@neobuni/contracts";
import { listEvents, upsertProviderConfig } from "@neobuni/db";
import { Effect, Layer } from "effect";

import type { FetchWebPageInput, ResolvedWebProvider, WebSearchInput } from "../integrations/web/provider";
import { WebSearchService } from "../integrations/web/provider";
import { createToolContext, executeOf, makeProviderServiceLayer, withDatabaseRuntime } from "./test-support";

const provider: ResolvedWebProvider = { apiKey: "sk-deepseek", baseUrl: "https://api.deepseek.com", kind: "deepseek" };

const document = {
  byline: "Aka",
  excerpt: "Example excerpt",
  extractionMethod: "provider" as const,
  fetchedAt: "2026-06-13T00:00:00.000Z",
  finalUrl: "https://example.com/post",
  language: "en",
  markdown: "# Example Post",
  plainText: "Example Post",
  publishedAt: "2026-06-13T00:00:00.000Z",
  siteName: "Example",
  statusCode: 200,
  title: "Example Post",
  url: "https://example.com/post",
  warnings: [],
};

const makeWebLayer = (input: { fetchCalls: FetchWebPageInput[]; searchCalls: WebSearchInput[]; requireError?: ProviderError }) =>
  Layer.succeed(
    WebSearchService,
    WebSearchService.of({
      fetchPage: (request) =>
        Effect.sync(() => {
          input.fetchCalls.push(request);
          return { document, provider: "deepseek" as const };
        }),
      requireProvider: (): Effect.Effect<ResolvedWebProvider, ProviderError> =>
        input.requireError ? Effect.fail(input.requireError) : Effect.succeed(provider),
      resolveProvider: () => Effect.succeed(input.requireError ? null : provider),
      search: (request) =>
        Effect.sync(() => {
          input.searchCalls.push(request);
          return {
            items: [
              {
                authority: null,
                publishedAt: "2026-06-13T00:00:00.000Z",
                rank: 1,
                rerankScore: null,
                snippet: "A first version of web tools for Buni.",
                sourceName: "GitHub",
                summary: null,
                title: "Buni Web Tools",
                url: "https://github.com/aka/buni",
              },
            ],
            provider: "deepseek" as const,
            query: request.query,
          };
        }),
    })
  );

const noProviderError = () =>
  new ProviderError({
    provider: "web",
    operation: "resolveProvider",
    message: "No web search provider configured. Set a DeepSeek API key in Settings → 模型与记忆 → 联网搜索.",
    retryable: false,
  });

const seedReasoningConfig = upsertProviderConfig("profile-1", "memory_reasoning", {
  provider: "openai",
  model: "gpt-4o-mini",
  apiKey: "sk-test",
  baseUrl: "https://api.openai.com/v1",
  enabled: true,
});

const importTool = <T>(loader: () => Promise<T>) => Effect.promise(loader);

describe("web tools", () => {
  it.effect("fetch_page fetches through the resolved provider and appends an event", () => {
    const fetchCalls: FetchWebPageInput[] = [];
    const layer = makeWebLayer({ fetchCalls, searchCalls: [] });
    return withDatabaseRuntime(layer, (harness) =>
      Effect.gen(function* () {
        const { createFetchPageTool } = yield* importTool(() => import("./fetch-page"));
        const execute = executeOf(createFetchPageTool(createToolContext(harness.runtime)));
        const result = yield* Effect.promise(() => execute({ url: "https://example.com/post" }));
        const events = yield* Effect.promise(() => harness.run(listEvents("profile-1")));
        expect(fetchCalls[0]).toMatchObject({ provider, url: "https://example.com/post" });
        expect(result.provider).toBe("deepseek");
        expect(result.document.title).toBe("Example Post");
        expect(events[0]?.type).toBe("tool.fetch_page");
      })
    );
  });

  it.effect("extract_page fetches the page and extracts structured data", () => {
    const fetchCalls: FetchWebPageInput[] = [];
    const completions: unknown[] = [];
    const layer = Layer.mergeAll(
      makeProviderServiceLayer({
        createChatCompletion: (config, messages, options) =>
          Effect.sync(() => {
            completions.push({ config, messages, options });
            return JSON.stringify({ tiers: [{ name: "Pro", price: 49 }] });
          }),
      }),
      makeWebLayer({ fetchCalls, searchCalls: [] })
    );
    return withDatabaseRuntime(layer, (harness) =>
      Effect.gen(function* () {
        yield* Effect.promise(() => harness.run(seedReasoningConfig));
        const { createExtractPageTool } = yield* importTool(() => import("./extract-page"));
        const execute = executeOf(createExtractPageTool(createToolContext(harness.runtime)));
        const result = yield* Effect.promise(() => execute({ url: "https://example.com/pricing", instruction: "Extract pricing tiers" }));
        const events = yield* Effect.promise(() => harness.run(listEvents("profile-1")));
        expect(fetchCalls).toHaveLength(1);
        expect(completions).toHaveLength(1);
        expect(result.document.title).toBe("Example Post");
        expect(result.data).toEqual({ tiers: [{ name: "Pro", price: 49 }] });
        expect(events[0]?.type).toBe("tool.extract_page");
      })
    );
  });

  it.effect("save_page_to_knowledge bridges normalized page content into knowledge ingest", () => {
    const fetchCalls: FetchWebPageInput[] = [];
    const layer = makeWebLayer({ fetchCalls, searchCalls: [] });
    return withDatabaseRuntime(layer, (harness) =>
      Effect.gen(function* () {
        const { createSavePageToKnowledgeTool } = yield* importTool(() => import("./save-page-to-knowledge"));
        const execute = executeOf(createSavePageToKnowledgeTool(createToolContext(harness.runtime)));
        const result = yield* Effect.promise(() => execute({ url: "https://example.com/post", trustLevel: "curated" }));
        const events = yield* Effect.promise(() => harness.run(listEvents("profile-1")));
        expect(fetchCalls).toHaveLength(1);
        expect(result).toMatchObject({ saved: true, created: true, sourceUri: "https://example.com/post" });
        expect(events[0]?.type).toBe("tool.save_page_to_knowledge");
      })
    );
  });

  it.effect("search_web returns candidate pages and appends an event", () => {
    const searchCalls: WebSearchInput[] = [];
    const layer = makeWebLayer({ fetchCalls: [], searchCalls });
    return withDatabaseRuntime(layer, (harness) =>
      Effect.gen(function* () {
        const { createSearchWebTool } = yield* importTool(() => import("./search-web"));
        const execute = executeOf(createSearchWebTool(createToolContext(harness.runtime)));
        const result = yield* Effect.promise(() => execute({ query: "buni ai agents", domain: "github.com", limit: 5 }));
        const events = yield* Effect.promise(() => harness.run(listEvents("profile-1")));
        expect(searchCalls[0]).toMatchObject({ count: 5, provider, query: "buni ai agents site:github.com" });
        expect(result).toMatchObject({ provider: "deepseek", count: 1, items: [{ title: "Buni Web Tools" }] });
        expect(events[0]?.type).toBe("tool.search_web");
      })
    );
  });

  it.effect("summarize_page summarizes the normalized page content and appends an event", () => {
    const fetchCalls: FetchWebPageInput[] = [];
    const layer = Layer.mergeAll(
      makeProviderServiceLayer({ createChatCompletion: () => Effect.succeed("Buni now supports summarizing normalized web pages.") }),
      makeWebLayer({ fetchCalls, searchCalls: [] })
    );
    return withDatabaseRuntime(layer, (harness) =>
      Effect.gen(function* () {
        yield* Effect.promise(() => harness.run(seedReasoningConfig));
        const { createSummarizePageTool } = yield* importTool(() => import("./summarize-page"));
        const execute = executeOf(createSummarizePageTool(createToolContext(harness.runtime)));
        const result = yield* Effect.promise(() => execute({ url: "https://example.com/post", goal: "Focus on the web tool rollout", length: "short" }));
        const events = yield* Effect.promise(() => harness.run(listEvents("profile-1")));
        expect(fetchCalls).toHaveLength(1);
        expect(result).toEqual({
          document: {
            url: "https://example.com/post",
            finalUrl: "https://example.com/post",
            title: "Example Post",
            siteName: "Example",
            publishedAt: "2026-06-13T00:00:00.000Z",
          },
          summary: "Buni now supports summarizing normalized web pages.",
          notes: ["goal_applied"],
        });
        expect(events[0]?.type).toBe("tool.summarize_page");
      })
    );
  });

  it.effect("fails with an actionable message when no provider is configured", () => {
    const layer = makeWebLayer({ fetchCalls: [], searchCalls: [], requireError: noProviderError() });
    return withDatabaseRuntime(layer, (harness) =>
      Effect.gen(function* () {
        const { createSearchWebTool } = yield* importTool(() => import("./search-web"));
        const execute = executeOf(createSearchWebTool(createToolContext(harness.runtime)));
        const error = yield* Effect.promise(() =>
          execute({ query: "buni", limit: 3 }).then(
            () => null,
            (cause: unknown) => cause
          )
        );
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).toContain("No web search provider configured");
      })
    );
  });
});
