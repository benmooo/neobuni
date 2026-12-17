import { describe, expect, it } from "@effect/vitest";
import { upsertProviderConfig } from "@neobuni/db";
import { Effect } from "effect";

import { makeProviderServiceLayer, withDatabaseRuntime } from "../tools/test-support";
import { summarizeWebPage } from "./summarize-web-page";

const document = {
  byline: "Aka",
  excerpt: "Example excerpt",
  extractionMethod: "provider" as const,
  fetchedAt: "2026-06-13T00:00:00.000Z",
  finalUrl: "https://example.com/post",
  language: "en",
  markdown: "# Example Post\n\nBuni adds web tools.",
  plainText: "Example Post. Buni adds web tools.",
  publishedAt: "2026-06-13T00:00:00.000Z",
  siteName: "Example",
  statusCode: 200,
  title: "Example Post",
  url: "https://example.com/post",
  warnings: [],
};

const seedProvider = (slot: "chat" | "memory_reasoning", model: string) =>
  upsertProviderConfig("profile-1", slot, { provider: "openai", model, apiKey: "sk-test", baseUrl: "https://api.openai.com/v1", enabled: true });

describe("summarizeWebPage", () => {
  it.effect("uses memory reasoning config first and records deterministic notes", () => {
    const calls: Array<{ config: { model: string }; messages: ReadonlyArray<{ content: string }> }> = [];
    const layer = makeProviderServiceLayer({
      createChatCompletion: (config, messages) =>
        Effect.sync(() => {
          calls.push({ config, messages });
          return "Buni now supports normalized web-page summaries.";
        }),
    });
    return withDatabaseRuntime(layer, (harness) =>
      Effect.gen(function* () {
        yield* Effect.promise(() => harness.run(seedProvider("memory_reasoning", "reasoning-model")));
        yield* Effect.promise(() => harness.run(seedProvider("chat", "chat-model")));
        const result = yield* Effect.promise(() =>
          harness.run(summarizeWebPage({ profileId: "profile-1", document, goal: "Focus on the new web tools", length: "short" }))
        );
        expect(result).toEqual({ summary: "Buni now supports normalized web-page summaries.", notes: ["goal_applied"] });
        expect(calls).toHaveLength(1);
        expect(calls[0]?.config.model).toBe("reasoning-model");
        expect(calls[0]?.messages[1]?.content).toContain("Focus on the new web tools");
      })
    );
  });

  it.effect("falls back to the chat provider when memory reasoning is unavailable", () => {
    const calls: Array<{ config: { model: string } }> = [];
    const layer = makeProviderServiceLayer({
      createChatCompletion: (config) =>
        Effect.sync(() => {
          calls.push({ config });
          return "Fallback summary.";
        }),
    });
    return withDatabaseRuntime(layer, (harness) =>
      Effect.gen(function* () {
        yield* Effect.promise(() => harness.run(seedProvider("chat", "chat-model")));
        const result = yield* Effect.promise(() => harness.run(summarizeWebPage({ profileId: "profile-1", document, length: "medium" })));
        expect(result).toEqual({ summary: "Fallback summary.", notes: [] });
        expect(calls[0]?.config.model).toBe("chat-model");
      })
    );
  });
});
