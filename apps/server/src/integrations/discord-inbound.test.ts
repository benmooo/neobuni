import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";

import { HttpClient } from "../effect/http";
import { EffectRunner } from "../effect/runner";
import { ProviderService } from "../providers/ProviderService";
import { DiscordService } from "./discord";
import { type DiscordInboundRuntimeInput, DiscordInboundService } from "./discord-inbound";
import { seedProfile, setupTestSchema, testDatabaseLayer } from "./test-support";

const makeLayer = (input: { runtimeCalls: DiscordInboundRuntimeInput[]; sendCalls: Array<{ url: string; body: string }> }) => {
  const discordLayer = DiscordService.layerFromConfig({
    botToken: "discord_bot_token_123",
    targetsJson: "{}",
  }).pipe(
    Layer.provide(
      HttpClient.layerTest({
        request: (url, init) => {
          input.sendCalls.push({
            url: String(url),
            body: typeof init?.body === "string" ? init.body : "",
          });
          return Effect.succeed(
            new Response(JSON.stringify({ id: "discord-message-1" }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            })
          );
        },
      })
    ),
    Layer.provideMerge(testDatabaseLayer())
  );
  const inboundLayer = DiscordInboundService.layerFromConfig({
    runExternalMessageTurn: (runtimeInput) =>
      Effect.sync(() => {
        input.runtimeCalls.push(runtimeInput);
        return { assistantText: "今天的 AI 热点如下" };
      }),
  }).pipe(
    Layer.provideMerge(discordLayer),
    Layer.provideMerge(ProviderService.layerTest({})),
    Layer.provideMerge(
      EffectRunner.layerFrom({
        runPromise: () => Promise.reject(new Error("unexpected runtime call")),
      })
    )
  );
  return inboundLayer;
};

describe("DiscordInboundService", () => {
  it.effect("dedupes, runs the prompt, and posts the reply back", () => {
    const runtimeCalls: DiscordInboundRuntimeInput[] = [];
    const sendCalls: Array<{ url: string; body: string }> = [];
    return Effect.gen(function* () {
      yield* setupTestSchema;
      yield* seedProfile("profile-1");
      const service = yield* DiscordInboundService;
      const request = {
        profileId: "profile-1",
        inboundPrompt: {
          eventId: "message-1",
          scopeKey: "guild-1:channel-1",
          targetId: "channel-1",
          latestUserText: "整理今天 AI 热点",
        },
      };
      const result = yield* service.handleInboundMessage(request);
      expect(result).toMatchObject({
        duplicate: false,
        delivered: true,
        assistantText: "今天的 AI 热点如下",
        messageId: "discord-message-1",
      });
      expect(runtimeCalls).toHaveLength(1);
      expect(runtimeCalls[0]).toMatchObject({
        profileId: "profile-1",
        latestUserText: "整理今天 AI 热点",
        platform: "discord",
        externalThreadId: "message-1",
        clientTimezone: null,
      });
      expect(sendCalls).toHaveLength(1);
      expect(sendCalls[0]?.url).toContain("/channels/channel-1/messages");
      expect(JSON.parse(sendCalls[0]?.body ?? "{}")).toEqual({
        content: "今天的 AI 热点如下",
      });
      const duplicate = yield* service.handleInboundMessage(request);
      expect(duplicate).toEqual({
        duplicate: true,
        delivered: false,
        assistantText: "",
        messageId: null,
      });
      expect(runtimeCalls).toHaveLength(1);
    }).pipe(Effect.provide(makeLayer({ runtimeCalls, sendCalls })));
  });
});
