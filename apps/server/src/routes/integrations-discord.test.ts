import { generateKeyPairSync, sign } from "node:crypto";

import { expect, layer } from "@effect/vitest";
import type { EffectRuntime } from "@neobuni/api/context";
import {
  createConversation,
  createExternalConversationBinding,
  type Database,
  getExternalConversationBinding,
  listConversations,
  upsertMessagingPlatformConfig,
} from "@neobuni/db";
import { resetTables, seedTestProfile, testDatabaseLayer } from "@neobuni/db/testing/test-database";
import { type Context, Effect, Layer } from "effect";
import { Hono } from "hono";

import { HttpClient } from "../effect/http";
import { EffectRunner } from "../effect/runner";
import { DiscordService } from "../integrations/discord";
import { type DiscordInboundRuntimeInput, DiscordInboundService } from "../integrations/discord-inbound";
import { ProviderService } from "../providers/ProviderService";
import { createDiscordIntegrationRoutes } from "./integrations-discord";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const publicKeyHex = publicKey.export({ format: "der", type: "spki" }).toString("hex");

const runtimeCalls: DiscordInboundRuntimeInput[] = [];

const signDiscordRequest = (input: { rawBody: string; timestamp: string }) =>
  sign(null, Buffer.from(`${input.timestamp}${input.rawBody}`, "utf8"), privateKey).toString("hex");

const discordLayer = DiscordService.layerFromConfig({
  botToken: "",
  targetsJson: "{}",
}).pipe(Layer.provide(HttpClient.layerTest({})), Layer.provideMerge(testDatabaseLayer("discord-integration-routes")));

const inboundLayer = DiscordInboundService.layerFromConfig({
  runExternalMessageTurn: (input) =>
    Effect.sync(() => {
      runtimeCalls.push(input);
      return { assistantText: "今天的 AI 热点如下" };
    }),
})
  .pipe(
    Layer.provide(ProviderService.layerTest({})),
    Layer.provide(
      EffectRunner.layerFrom({
        runPromise: () => Promise.reject(new Error("unexpected runtime call")),
      })
    )
  )
  .pipe(Layer.provideMerge(discordLayer));

type TestServices = Database | DiscordService | DiscordInboundService;

const testLayer: Layer.Layer<TestServices> = inboundLayer as Layer.Layer<TestServices>;

const makeRuntime = (context: Context.Context<TestServices>): EffectRuntime => ({
  runPromise: <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.runPromise(Effect.provide(effect, context as unknown as Context.Context<R>) as Effect.Effect<A, E, never>),
});

const resetState = Effect.gen(function* () {
  yield* resetTables(
    "runtime_spans",
    "runtime_turns",
    "messages",
    "conversations",
    "external_conversation_bindings",
    "external_event_receipts",
    "messaging_targets",
    "messaging_integrations",
    "profiles",
    "`user`"
  );
  runtimeCalls.length = 0;
});

const prepare = Effect.gen(function* () {
  yield* resetState;
  yield* seedTestProfile({ email: "discord-routes@example.com" });
  yield* upsertMessagingPlatformConfig("profile-1", "discord", {
    appId: "discord_app_123",
    botToken: "",
    enabled: true,
    metadata: {},
    publicKey: publicKeyHex,
    targets: [],
    webhookSecret: "",
  });
});

const request = (
  runtime: EffectRuntime,
  input: {
    body: string;
    signature?: string;
    timestamp?: string;
  }
) => {
  const app = new Hono().route("/v1/integrations/discord", createDiscordIntegrationRoutes({ runtime }));
  const timestamp = input.timestamp ?? "1718400000";
  return Effect.promise(async () => {
    const response = await app.request("/v1/integrations/discord/events", {
      body: input.body,
      headers: {
        "content-type": "application/json",
        "x-signature-ed25519": input.signature ?? signDiscordRequest({ rawBody: input.body, timestamp }),
        "x-signature-timestamp": timestamp,
      },
      method: "POST",
    });
    return {
      json: (await response.json()) as unknown,
      status: response.status,
    };
  });
};

const bindRuntime = Effect.gen(function* () {
  const context = yield* Effect.context<TestServices>();
  return makeRuntime(context);
});

const slashCommandBody = JSON.stringify({
  application_id: "discord_app_123",
  channel_id: "channel-1",
  data: {
    name: "buni",
    options: [{ name: "prompt", type: 3, value: "整理今天 AI 热点" }],
  },
  guild_id: "guild-1",
  id: "interaction-1",
  type: 2,
});

layer(testLayer)("discord integration routes", (it) => {
  it.effect("returns a Discord PING response after verifying the signature", () =>
    Effect.gen(function* () {
      yield* prepare;
      const runtime = yield* bindRuntime;

      const response = yield* request(runtime, {
        body: JSON.stringify({
          application_id: "discord_app_123",
          id: "interaction-1",
          type: 1,
        }),
        timestamp: "1718400000",
      });

      expect(response.status).toBe(200);
      expect(response.json).toEqual({ type: 1 });
      expect(runtimeCalls).toHaveLength(0);
    })
  );

  it.effect("creates a hidden conversation binding and replies with the runtime output", () =>
    Effect.gen(function* () {
      yield* prepare;
      const runtime = yield* bindRuntime;

      const response = yield* request(runtime, {
        body: slashCommandBody,
        timestamp: "1718400001",
      });

      expect(response.status).toBe(200);
      expect(response.json).toEqual({
        data: { content: "今天的 AI 热点如下" },
        type: 4,
      });
      expect(runtimeCalls).toHaveLength(1);
      expect(runtimeCalls[0]).toMatchObject({
        clientTimezone: null,
        externalThreadId: "interaction-1",
        latestUserText: "整理今天 AI 热点",
        platform: "discord",
        profileId: "profile-1",
      });
      const binding = yield* getExternalConversationBinding({
        platform: "discord",
        profileId: "profile-1",
        scopeKey: "guild-1:channel-1",
        scopeType: "guild_channel",
      });
      expect(binding?.conversationId).toBe(runtimeCalls[0]?.conversationId);
      const conversations = yield* listConversations("profile-1", {
        includeHidden: true,
      });
      expect(conversations).toHaveLength(1);
      expect(conversations[0]?.id).toBe(runtimeCalls[0]?.conversationId);

      const duplicate = yield* request(runtime, {
        body: slashCommandBody,
        timestamp: "1718400001",
      });
      expect(duplicate.json).toEqual({
        data: { content: "Duplicate interaction ignored." },
        type: 4,
      });
      expect(runtimeCalls).toHaveLength(1);
    })
  );

  it.effect("reuses an existing resolved window instead of creating a new conversation manually", () =>
    Effect.gen(function* () {
      yield* prepare;
      const conversation = yield* createConversation("profile-1", {
        hidden: true,
        modelKey: "default",
        title: "[discord] guild-1:channel-1",
      });
      yield* createExternalConversationBinding({
        conversationId: conversation.id,
        platform: "discord",
        profileId: "profile-1",
        scopeKey: "guild-1:channel-1",
        scopeType: "guild_channel",
      });
      const runtime = yield* bindRuntime;

      const response = yield* request(runtime, {
        body: slashCommandBody,
        timestamp: "1718400003",
      });

      expect(response.status).toBe(200);
      expect(runtimeCalls).toHaveLength(1);
      expect(runtimeCalls[0]?.conversationId).toBe(conversation.id);
      expect(yield* listConversations("profile-1", { includeHidden: true })).toHaveLength(1);
    })
  );

  it.effect("rejects requests with an invalid Discord signature", () =>
    Effect.gen(function* () {
      yield* prepare;
      const runtime = yield* bindRuntime;

      const response = yield* request(runtime, {
        body: JSON.stringify({
          application_id: "discord_app_123",
          id: "interaction-1",
          type: 1,
        }),
        signature: "deadbeef",
        timestamp: "1718400002",
      });

      expect(response.status).toBe(401);
      expect(runtimeCalls).toHaveLength(0);
    })
  );
});
