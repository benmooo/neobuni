import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";

import { HttpClient, type HttpClientShape } from "../effect/http";
import { type TelegramIntegrationConfig, TelegramService } from "./telegram";
import { setupTestSchema, testDatabaseLayer } from "./test-support";

const targetsJson = JSON.stringify({
  friends_topic: {
    label: "Friends Topic",
    targetType: "topic",
    targetId: "-1001234567890",
    metadata: { messageThreadId: 42 },
  },
});

const baseConfig: TelegramIntegrationConfig = {
  botToken: "telegram_bot_token_123",
  webhookSecret: "telegram-secret",
  targetsJson,
};

const makeLayer = (config: TelegramIntegrationConfig, request: HttpClientShape["request"]) =>
  TelegramService.layerFromConfig(config).pipe(Layer.provide(HttpClient.layerTest({ request })), Layer.provideMerge(testDatabaseLayer()));

const failHttp: HttpClientShape["request"] = () => Effect.die("unexpected HTTP request");

const jsonResponse = (payload: unknown) =>
  new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

describe("telegram integration", () => {
  it.effect("lists enabled targets from the configured environment", () =>
    Effect.gen(function* () {
      yield* setupTestSchema;
      const telegram = yield* TelegramService;
      const targets = yield* telegram.listTargets("profile-telegram-test-1");
      expect(targets).toEqual([
        {
          platform: "telegram",
          targetAlias: "friends_topic",
          targetId: "-1001234567890",
          label: "Friends Topic",
        },
      ]);
    }).pipe(Effect.provide(makeLayer(baseConfig, failHttp)))
  );

  it.effect("sends a telegram text message through a target alias", () => {
    const calls: Array<{
      url: string;
      method: string;
      body: string;
      headers: Record<string, string>;
      proxy?: string;
      timeoutMs?: number;
      maxRetries?: number;
    }> = [];
    return Effect.gen(function* () {
      yield* setupTestSchema;
      const telegram = yield* TelegramService;
      const result = yield* telegram.sendMessage("profile-telegram-test-1", {
        targetAlias: "friends_topic",
        message: { type: "text", text: "top stories ready" },
        replyToMessageId: 77,
      });
      expect(result.delivered).toBe(true);
      expect(result.messageId).toBe("987");
      expect(result.target).toMatchObject({
        platform: "telegram",
        targetAlias: "friends_topic",
        targetId: "-1001234567890",
      });
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({
        url: "https://api.telegram.org/bottelegram_bot_token_123/sendMessage",
        method: "POST",
        proxy: undefined,
        timeoutMs: 30_000,
        maxRetries: 3,
      });
      expect(JSON.parse(calls[0]?.body ?? "{}")).toEqual({
        chat_id: "-1001234567890",
        text: "top stories ready",
        message_thread_id: 42,
        reply_parameters: { message_id: 77 },
      });
    }).pipe(
      Effect.provide(
        makeLayer(baseConfig, (input, init, options) => {
          calls.push({
            url: String(input),
            method: init?.method ?? "GET",
            body: typeof init?.body === "string" ? init.body : "",
            headers: Object.fromEntries(Object.entries(init?.headers ?? {}).map(([key, value]) => [key, String(value)])),
            proxy: (init as { proxy?: string } | undefined)?.proxy,
            timeoutMs: options?.timeoutMs,
            maxRetries: options?.maxRetries,
          });
          return Effect.succeed(jsonResponse({ ok: true, result: { message_id: 987 } }));
        })
      )
    );
  });

  it.effect("passes the configured proxy and timeout options to HTTP", () => {
    const proxies: Array<string | undefined> = [];
    return Effect.gen(function* () {
      yield* setupTestSchema;
      const telegram = yield* TelegramService;
      yield* telegram.sendMessage("profile-telegram-test-1", {
        targetAlias: "friends_topic",
        message: { type: "text", text: "through the proxy" },
      });
      expect(proxies).toEqual(["http://127.0.0.1:10808"]);
    }).pipe(
      Effect.provide(
        makeLayer({ ...baseConfig, proxyUrl: "http://127.0.0.1:10808", timeoutMs: 1234 }, (_input, init) => {
          proxies.push((init as { proxy?: string } | undefined)?.proxy);
          return Effect.succeed(jsonResponse({ ok: true, result: { message_id: 1 } }));
        })
      )
    );
  });

  it.effect("returns a typed integration error when not configured", () =>
    Effect.gen(function* () {
      yield* setupTestSchema;
      const telegram = yield* TelegramService;
      const error = yield* telegram
        .sendMessage("profile-telegram-test-1", {
          targetAlias: "friends_topic",
          message: { type: "text", text: "hello" },
        })
        .pipe(Effect.flip);
      expect(error._tag).toBe("IntegrationError");
    }).pipe(Effect.provide(makeLayer({ targetsJson, botToken: "" }, failHttp)))
  );
});
