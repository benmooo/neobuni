import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";

import { HttpClient, type HttpClientShape } from "../effect/http";
import { type DiscordIntegrationConfig, DiscordService } from "./discord";
import { setupTestSchema, testDatabaseLayer } from "./test-support";

const baseConfig: DiscordIntegrationConfig = {
  botToken: "discord_bot_token_123",
  appId: "discord_app_123",
  publicKey: "a".repeat(64),
  targetsJson: JSON.stringify({
    friends_room: {
      label: "Friends Room",
      targetType: "channel",
      targetId: "123456789012345678",
    },
  }),
};

const makeLayer = (config: DiscordIntegrationConfig, request: HttpClientShape["request"]) =>
  DiscordService.layerFromConfig(config).pipe(Layer.provide(HttpClient.layerTest({ request })), Layer.provideMerge(testDatabaseLayer()));

describe("discord integration", () => {
  it.effect("lists enabled targets from the configured environment", () =>
    Effect.gen(function* () {
      yield* setupTestSchema;
      const discord = yield* DiscordService;
      const targets = yield* discord.listTargets("profile-discord-test-1");
      expect(targets).toEqual([
        {
          platform: "discord",
          targetAlias: "friends_room",
          targetId: "123456789012345678",
          label: "Friends Room",
        },
      ]);
    }).pipe(Effect.provide(makeLayer(baseConfig, () => Effect.die("unexpected HTTP request"))))
  );

  it.effect("sends a channel message through the configured alias", () => {
    const calls: Array<{
      url: string;
      method: string;
      body: string;
      headers: Record<string, string>;
    }> = [];
    return Effect.gen(function* () {
      yield* setupTestSchema;
      const discord = yield* DiscordService;
      const result = yield* discord.sendMessage("profile-discord-test-1", {
        targetAlias: "friends_room",
        message: { type: "text", text: "top stories ready" },
      });
      expect(result).toMatchObject({
        delivered: true,
        messageId: "discord_message_123",
        target: {
          platform: "discord",
          targetAlias: "friends_room",
          targetId: "123456789012345678",
        },
      });
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({
        url: "https://discord.com/api/v10/channels/123456789012345678/messages",
        method: "POST",
      });
      expect(calls[0]?.headers.Authorization).toBe("Bot discord_bot_token_123");
      expect(JSON.parse(calls[0]?.body ?? "{}")).toEqual({
        content: "top stories ready",
      });
    }).pipe(
      Effect.provide(
        makeLayer(baseConfig, (input, init) => {
          calls.push({
            url: String(input),
            method: init?.method ?? "GET",
            body: typeof init?.body === "string" ? init.body : "",
            headers: Object.fromEntries(Object.entries(init?.headers ?? {}).map(([key, value]) => [key, String(value)])),
          });
          return Effect.succeed(
            new Response(JSON.stringify({ id: "discord_message_123" }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            })
          );
        })
      )
    );
  });
});
