import { createPublicKey, verify } from "node:crypto";
import type { ChannelMessagePayload, DiscordMessagingConfig, DiscordMessagingConfigInput } from "@neobuni/contracts";
import { Database } from "@neobuni/db";
import { Context, Effect, Layer, Schema } from "effect";

import { HttpClient, type HttpClientShape } from "../effect/http";
import { failIntegration, postJsonInit, requestIntegrationJsonOrNull, type ServiceError } from "./internal";
import {
  assertChannelConfigured,
  type ChannelEnvConfig,
  type ChannelTargetSummary,
  type ConfigMethods,
  channelTargetSummaries,
  makeChannelConfigOps,
  normalizeBaseUrl,
  previewText,
  readChannelEnvFromProcess,
  resolveChannelTarget,
} from "./messaging-common";

interface DiscordResolvedTarget {
  platform: "discord";
  targetAlias: string | null;
  targetId: string;
}
interface SendDiscordMessageInput {
  message: ChannelMessagePayload;
  targetAlias?: string;
  targetId?: string;
}
interface SendDiscordMessageResult {
  delivered: boolean;
  messageId: string | null;
  preview: string;
  target: DiscordResolvedTarget;
}
interface DiscordServiceShape extends ConfigMethods<DiscordMessagingConfig, DiscordMessagingConfigInput> {
  sendMessage: (profileId: string, input: SendDiscordMessageInput) => Effect.Effect<SendDiscordMessageResult, ServiceError>;
  verifyInteractionSignature: (input: { rawBody: string; signature: string; timestamp: string; publicKey: string }) => boolean;
}

type DiscordTargetSummary = ChannelTargetSummary;
type DiscordServiceError = ServiceError;
type DiscordIntegrationConfig = ChannelEnvConfig;

const DEFAULT_API_BASE_URL = "https://discord.com/api/v10";
const sendResponseSchema = Schema.Struct({ id: Schema.optional(Schema.String) });

const hexToBuffer = (value: string) => Buffer.from(value, "hex");

const verifyDiscordInteractionSignature = (input: { rawBody: string; signature: string; timestamp: string; publicKey: string }) =>
  verify(
    null,
    Buffer.from(`${input.timestamp}${input.rawBody}`, "utf8"),
    createPublicKey({ key: hexToBuffer(input.publicKey), format: "der", type: "spki" }),
    hexToBuffer(input.signature)
  );

const makeDiscordService = (config: ChannelEnvConfig, database: Database["Service"], http: HttpClientShape) => {
  const ops = makeChannelConfigOps("discord", database, config);
  const apiBaseUrl = normalizeBaseUrl(config.apiBaseUrl, DEFAULT_API_BASE_URL);
  const requestOptions = { timeoutMs: config.timeoutMs ?? 30_000, maxRetries: config.maxRetries ?? 3 };

  const sendMessage = Effect.fnUntraced(function* (
    profileId: string,
    input: SendDiscordMessageInput
  ): Effect.fn.Return<SendDiscordMessageResult, ServiceError> {
    if (input.message.type !== "text") {
      return yield* failIntegration("discord", "sendMessage", "Discord Phase 1 only supports text messages.");
    }
    const effective = yield* ops.getEffective(profileId);
    yield* assertChannelConfigured("discord", "Discord", "NEOBUNI_DISCORD_BOT_TOKEN", effective);
    const resolved = yield* resolveChannelTarget("discord", "Discord", effective, input);
    const payload = yield* requestIntegrationJsonOrNull(
      http,
      sendResponseSchema,
      `${apiBaseUrl}/channels/${resolved.targetId}/messages`,
      postJsonInit({ content: input.message.text }, { Authorization: `Bot ${effective.botToken}` }),
      "discord",
      "sendMessage",
      requestOptions
    );
    return {
      delivered: true,
      messageId: payload?.id ?? null,
      target: { platform: "discord", targetAlias: resolved.targetAlias, targetId: resolved.targetId },
      preview: previewText(input.message.text),
    };
  });

  const listTargets = Effect.fnUntraced(function* (profileId: string) {
    return channelTargetSummaries("discord", yield* ops.getEffective(profileId));
  });

  return Effect.succeed(
    DiscordService.of({
      getEffectiveConfig: ops.getEffective,
      listTargets,
      saveConfig: ops.save,
      sendMessage,
      verifyInteractionSignature: verifyDiscordInteractionSignature,
    })
  );
};

export class DiscordService extends Context.Service<DiscordService, DiscordServiceShape>()("@neobuni/server/integrations/DiscordService") {
  static readonly layerFromConfig = (config: ChannelEnvConfig): Layer.Layer<DiscordService, never, Database | HttpClient> =>
    Layer.effect(
      DiscordService,
      Effect.gen(function* () {
        return yield* makeDiscordService(config, yield* Database, yield* HttpClient);
      })
    );
  static readonly layer = Layer.effect(
    DiscordService,
    Effect.gen(function* () {
      return yield* makeDiscordService(readChannelEnvFromProcess("discord"), yield* Database, yield* HttpClient);
    })
  );
}

export type {
  DiscordIntegrationConfig,
  DiscordResolvedTarget,
  DiscordServiceError,
  DiscordServiceShape,
  DiscordTargetSummary,
  SendDiscordMessageInput,
  SendDiscordMessageResult,
};
export { verifyDiscordInteractionSignature };
