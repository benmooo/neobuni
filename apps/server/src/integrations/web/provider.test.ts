import { describe, expect, it } from "@effect/vitest";
import { Database } from "@neobuni/db";
import { Effect, Layer } from "effect";

import { HttpClient, type HttpClientShape } from "../../effect/http";
import { seedProfile, setupTestSchema, testDatabaseLayer } from "../test-support";
import { isDeepSeekHost, WebSearchService } from "./provider";

const makeLayer = (request: HttpClientShape["request"]) =>
  WebSearchService.layer.pipe(Layer.provide(HttpClient.layerTest({ request })), Layer.provideMerge(testDatabaseLayer()));

const noHttp: HttpClientShape["request"] = () => Effect.die("unexpected HTTP request");

const insertProviderConfig = (input: {
  profileId: string;
  slot: "memory_reasoning" | "web_search";
  provider: string;
  apiKey: string;
  baseUrl: string;
  enabled?: boolean;
}) =>
  Effect.gen(function* () {
    const database = yield* Database;
    const now = "2026-05-01T00:00:00.000Z";
    yield* Effect.promise(() =>
      database.client.execute({
        sql: "INSERT INTO provider_configs (id, profile_id, slot, provider, protocol, model, api_key, base_url, enabled, metadata_json, created_at, updated_at) VALUES (?, ?, ?, ?, 'openai', 'model', ?, ?, ?, '{}', ?, ?)",
        args: [crypto.randomUUID(), input.profileId, input.slot, input.provider, input.apiKey, input.baseUrl, input.enabled === false ? 0 : 1, now, now],
      })
    );
  });

const seedProvider = (input: { slot: "memory_reasoning" | "web_search"; provider?: string; apiKey?: string; baseUrl?: string; enabled?: boolean }) =>
  Effect.gen(function* () {
    yield* setupTestSchema;
    yield* seedProfile("profile-1");
    yield* insertProviderConfig({
      profileId: "profile-1",
      slot: input.slot,
      provider: input.provider ?? "deepseek",
      apiKey: input.apiKey ?? "sk_test",
      baseUrl: input.baseUrl ?? "",
      enabled: input.enabled ?? true,
    });
  });

describe("isDeepSeekHost", () => {
  it.effect("recognizes DeepSeek hosts only", () =>
    Effect.sync(() => {
      expect(isDeepSeekHost("https://api.deepseek.com")).toBe(true);
      expect(isDeepSeekHost("https://api.deepseek.com/v1")).toBe(true);
      expect(isDeepSeekHost("https://opencode.ai/inference/go/openai/v1")).toBe(false);
      expect(isDeepSeekHost("not a url")).toBe(false);
    })
  );
});

describe("resolveProvider", () => {
  it.effect("uses the dedicated web search key before the reasoning key", () =>
    Effect.gen(function* () {
      yield* seedProvider({ slot: "web_search", apiKey: "sk_search", baseUrl: "https://api.deepseek.com" });
      yield* insertProviderConfig({
        profileId: "profile-1",
        slot: "memory_reasoning",
        provider: "deepseek",
        apiKey: "sk_test",
        baseUrl: "",
      });
      const web = yield* WebSearchService;
      const provider = yield* web.resolveProvider("profile-1");
      expect(provider).toEqual({
        apiKey: "sk_search",
        baseUrl: "https://api.deepseek.com",
        kind: "deepseek",
      });
    }).pipe(Effect.provide(makeLayer(noHttp)))
  );

  it.effect("respects an explicitly disabled web search slot", () =>
    Effect.gen(function* () {
      yield* seedProvider({
        slot: "web_search",
        apiKey: "sk_search",
        baseUrl: "https://api.deepseek.com",
        enabled: false,
      });
      yield* insertProviderConfig({
        profileId: "profile-1",
        slot: "memory_reasoning",
        provider: "deepseek",
        apiKey: "sk_test",
        baseUrl: "",
      });
      const web = yield* WebSearchService;
      expect(yield* web.resolveProvider("profile-1")).toBeNull();
    }).pipe(Effect.provide(makeLayer(noHttp)))
  );

  it.effect("does not fall back when the web search slot has no key", () =>
    Effect.gen(function* () {
      yield* seedProvider({
        slot: "web_search",
        apiKey: " ",
        baseUrl: "https://api.deepseek.com",
      });
      yield* insertProviderConfig({
        profileId: "profile-1",
        slot: "memory_reasoning",
        provider: "deepseek",
        apiKey: "sk_test",
        baseUrl: "",
      });
      const web = yield* WebSearchService;
      expect(yield* web.resolveProvider("profile-1")).toBeNull();
    }).pipe(Effect.provide(makeLayer(noHttp)))
  );

  it.effect("prefers the reasoning provider key when it is DeepSeek", () =>
    Effect.gen(function* () {
      yield* seedProvider({ slot: "memory_reasoning" });
      const web = yield* WebSearchService;
      expect(yield* web.resolveProvider("profile-1")).toEqual({
        apiKey: "sk_test",
        baseUrl: "https://api.deepseek.com",
        kind: "deepseek",
      });
    }).pipe(Effect.provide(makeLayer(noHttp)))
  );

  it.effect("accepts a DeepSeek-compatible base url on any provider label", () =>
    Effect.gen(function* () {
      yield* seedProvider({
        slot: "memory_reasoning",
        provider: "openai",
        apiKey: "sk_test",
        baseUrl: "https://api.deepseek.com/v1/",
      });
      const web = yield* WebSearchService;
      const provider = yield* web.resolveProvider("profile-1");
      expect(provider?.kind).toBe("deepseek");
      expect(provider?.baseUrl).toBe("https://api.deepseek.com/v1/");
    }).pipe(Effect.provide(makeLayer(noHttp)))
  );

  it.effect("returns null when the reasoning key is not DeepSeek", () =>
    Effect.gen(function* () {
      yield* seedProvider({
        slot: "memory_reasoning",
        provider: "openai",
        apiKey: "sk_openai",
        baseUrl: "https://api.openai.com/v1",
      });
      const web = yield* WebSearchService;
      expect(yield* web.resolveProvider("profile-1")).toBeNull();
    }).pipe(Effect.provide(makeLayer(noHttp)))
  );

  it.effect("returns null when nothing is configured", () =>
    Effect.gen(function* () {
      yield* setupTestSchema;
      const web = yield* WebSearchService;
      expect(yield* web.resolveProvider("profile-1")).toBeNull();
    }).pipe(Effect.provide(makeLayer(noHttp)))
  );

  it.effect("degrades to null when lookups fail", () =>
    Effect.gen(function* () {
      const web = yield* WebSearchService;
      expect(yield* web.resolveProvider("profile-1")).toBeNull();
    }).pipe(Effect.provide(makeLayer(noHttp)))
  );
});

describe("requireProvider", () => {
  it.effect("fails with an actionable typed error when unconfigured", () =>
    Effect.gen(function* () {
      yield* setupTestSchema;
      const web = yield* WebSearchService;
      const error = yield* web.requireProvider("profile-1").pipe(Effect.flip);
      expect(error).toMatchObject({
        _tag: "ProviderError",
        message: "No web search provider configured. Set a DeepSeek API key in Settings → 模型与记忆 → 联网搜索.",
      });
    }).pipe(Effect.provide(makeLayer(noHttp)))
  );

  it.effect("returns the resolved provider", () =>
    Effect.gen(function* () {
      yield* seedProvider({ slot: "memory_reasoning" });
      const web = yield* WebSearchService;
      expect(yield* web.requireProvider("profile-1")).toEqual({
        apiKey: "sk_test",
        baseUrl: "https://api.deepseek.com",
        kind: "deepseek",
      });
    }).pipe(Effect.provide(makeLayer(noHttp)))
  );
});
