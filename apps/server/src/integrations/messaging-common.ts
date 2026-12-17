import type {
  IntegrationError,
  MessagingPlatform,
  TelegramMessagingConfig,
  TelegramMessagingConfigInput,
  TelegramMessagingTargetInput,
} from "@neobuni/contracts";
import {
  type Database,
  getStoredMessagingPlatformConfig,
  type StoredMessagingPlatformConfig,
  type StoredMessagingTarget,
  upsertMessagingPlatformConfig,
} from "@neobuni/db";
import { Effect, Option, Schema } from "effect";

import {
  type ConfigError,
  decodeTargets,
  failIntegration,
  makeProfileConfigOps,
  type ServiceError,
  trimmedNonEmptyString,
  unknownToRecord,
  unknownToTrimmedStringOrNull,
} from "./internal";

export type ChannelPlatform = "telegram" | "discord";
export type ChannelTargetInput = TelegramMessagingTargetInput;
export type ChannelConfig = TelegramMessagingConfig;
export type ChannelConfigInput = TelegramMessagingConfigInput;
export interface ChannelEnvConfig {
  apiBaseUrl?: string;
  appId?: string;
  botToken?: string;
  botUsername?: string;
  maxRetries?: number;
  proxyUrl?: string;
  publicKey?: string;
  targetsJson?: string;
  timeoutMs?: number;
  webhookSecret?: string;
}
export interface ChannelTargetSummary {
  label: string | null;
  platform: ChannelPlatform;
  targetAlias: string;
  targetId: string;
}
export interface ResolvedChannelTarget {
  metadata: Record<string, unknown>;
  targetAlias: string | null;
  targetId: string;
}
export interface ConfigMethods<C, I, T = ChannelTargetSummary> {
  getEffectiveConfig: (profileId: string) => Effect.Effect<C, ConfigError>;
  listTargets: (profileId: string) => Effect.Effect<T[], ConfigError>;
  saveConfig: (profileId: string, input: I) => Effect.Effect<C, ServiceError>;
}

const channelTargetTypeSchema = Schema.Literals(["channel", "group", "supergroup", "topic"]);
const channelTargetEntrySchema = Schema.Struct({
  enabled: Schema.optional(Schema.Boolean),
  label: unknownToTrimmedStringOrNull,
  metadata: unknownToRecord,
  targetId: trimmedNonEmptyString,
  targetType: channelTargetTypeSchema,
});

const parseChannelTargetsJson = (value: string | undefined) =>
  decodeTargets(
    value,
    channelTargetEntrySchema,
    (alias, target): ChannelTargetInput => ({
      alias,
      label: target.label ?? "",
      targetType: target.targetType,
      targetId: target.targetId,
      enabled: target.enabled ?? true,
      metadata: target.metadata,
    })
  );

export const readChannelEnvFromProcess = (platform: ChannelPlatform): ChannelEnvConfig => {
  const env = process.env;
  const prefix = platform === "telegram" ? "NEOBUNI_TELEGRAM" : "NEOBUNI_DISCORD";
  const read = (suffix: string) => env[`${prefix}_${suffix}`]?.trim() ?? "";
  return {
    apiBaseUrl: env[`${prefix}_API_BASE_URL`],
    appId: platform === "discord" ? read("APP_ID") : "",
    botToken: read("BOT_TOKEN"),
    botUsername: platform === "telegram" ? read("BOT_USERNAME") : "",
    proxyUrl: platform === "telegram" ? read("PROXY_URL") : "",
    publicKey: platform === "discord" ? read("PUBLIC_KEY") : "",
    targetsJson: env[`${prefix}_TARGETS_JSON`],
    webhookSecret: read("WEBHOOK_SECRET"),
  };
};

export const createChannelConfig = (platform: ChannelPlatform, profileId: string, input?: Partial<ChannelConfig>): ChannelConfig => {
  const now = new Date().toISOString();
  return {
    id: `${platform}-config-default`,
    profileId,
    source: "default",
    enabled: false,
    botToken: "",
    appId: "",
    publicKey: "",
    webhookSecret: "",
    metadata: {},
    targets: [],
    createdAt: now,
    updatedAt: now,
    ...input,
  };
};

const mapStoredChannelTarget = (target: StoredMessagingTarget): ChannelTargetInput => ({
  ...target,
  targetType: Option.getOrElse(Schema.decodeUnknownOption(channelTargetTypeSchema)(target.targetType), () => "channel" as const),
});

export const toChannelConfig = (platform: ChannelPlatform, profileId: string, stored: StoredMessagingPlatformConfig | null): ChannelConfig | null =>
  stored
    ? createChannelConfig(platform, profileId, {
        id: stored.id,
        source: stored.source,
        enabled: stored.enabled,
        botToken: stored.botToken,
        appId: stored.appId,
        publicKey: stored.publicKey,
        webhookSecret: stored.webhookSecret,
        metadata: stored.metadata,
        targets: stored.targets.map(mapStoredChannelTarget),
        createdAt: stored.createdAt,
        updatedAt: stored.updatedAt,
      })
    : null;

const readEnvChannelConfig = (platform: ChannelPlatform, profileId: string, env: ChannelEnvConfig, targets: ChannelTargetInput[]): ChannelConfig | null => {
  const token = env.botToken?.trim() ?? "";
  const webhookSecret = env.webhookSecret?.trim() ?? "";
  const botUsername = env.botUsername?.trim() ?? "";
  const appId = platform === "discord" ? (env.appId?.trim() ?? "") : "";
  const publicKey = platform === "discord" ? (env.publicKey?.trim() ?? "") : "";
  const present = token || webhookSecret || botUsername || appId || publicKey || targets.length > 0;
  if (!present) {
    return null;
  }
  return createChannelConfig(platform, profileId, {
    source: "env",
    enabled: token.length > 0,
    botToken: token,
    appId,
    publicKey,
    webhookSecret,
    metadata: botUsername.length > 0 ? { botUsername } : {},
    targets,
  });
};

export const makeChannelConfigOps = (platform: ChannelPlatform, database: Database["Service"], env: ChannelEnvConfig) => {
  const targets = parseChannelTargetsJson(env.targetsJson);
  return makeProfileConfigOps<StoredMessagingPlatformConfig, ChannelConfig, ChannelConfigInput>(database, {
    integration: platform,
    label: platform === "telegram" ? "Telegram" : "Discord",
    load: (profileId) => getStoredMessagingPlatformConfig(profileId, platform as MessagingPlatform),
    save: (profileId, input) => upsertMessagingPlatformConfig(profileId, platform as MessagingPlatform, input),
    fromStored: (profileId, stored) => toChannelConfig(platform, profileId, stored) ?? createChannelConfig(platform, profileId),
    fromEnv: (profileId) => readEnvChannelConfig(platform, profileId, env, targets),
    empty: (profileId) => createChannelConfig(platform, profileId),
  });
};

export const channelTargetSummaries = (platform: ChannelPlatform, config: ChannelConfig): ChannelTargetSummary[] =>
  config.targets
    .filter((target) => target.enabled)
    .map((target) => ({
      platform,
      targetAlias: target.alias,
      targetId: target.targetId,
      label: target.label.trim().length > 0 ? target.label : null,
    }));

export const assertChannelConfigured = (platform: ChannelPlatform, display: string, envVar: string, config: ChannelConfig) =>
  !config.enabled || config.botToken.trim().length === 0
    ? failIntegration(
        platform,
        "getEffectiveConfig",
        `${display} integration is not configured. Save the bot token in Settings > Messaging > ${display} or set ${envVar}.`
      )
    : Effect.void;

export const resolveChannelTarget = (
  platform: ChannelPlatform,
  display: string,
  config: ChannelConfig,
  input: { targetAlias?: string; targetId?: string }
): Effect.Effect<ResolvedChannelTarget, IntegrationError> =>
  Effect.gen(function* () {
    const enabled = config.targets.filter((target) => target.enabled);
    if (input.targetAlias) {
      const target = enabled.find((item) => item.alias === input.targetAlias);
      if (!target) {
        return yield* failIntegration(platform, "resolveTarget", `Unknown ${display} target alias: ${input.targetAlias}.`);
      }
      return { targetAlias: target.alias, targetId: target.targetId, metadata: target.metadata };
    }
    if (input.targetId) {
      const target = enabled.find((item) => item.targetId === input.targetId);
      return { targetAlias: target?.alias ?? null, targetId: input.targetId, metadata: target?.metadata ?? {} };
    }
    if (enabled.length === 1) {
      const target = enabled[0]!;
      return { targetAlias: target.alias, targetId: target.targetId, metadata: target.metadata };
    }
    return yield* failIntegration(
      platform,
      "resolveTarget",
      `send_channel_message requires a ${display} targetAlias or targetId. If exactly one ${display} target is enabled, omitting both will use it automatically.`
    );
  });

export const resolveTargetByAliasOrPair = <T extends { alias: string; enabled: boolean }, R>(input: {
  integration: string;
  display: string;
  targets: readonly T[];
  targetAlias?: string;
  explicitAny: boolean;
  explicitComplete: boolean;
  aliasHint: string;
  missingMessage: string;
  fromTarget: (target: T, alias: string) => R;
  fromExplicit: () => R;
}): Effect.Effect<R, IntegrationError> =>
  Effect.gen(function* () {
    const enabled = input.targets.filter((target) => target.enabled);
    if (input.targetAlias) {
      const target = enabled.find((item) => item.alias === input.targetAlias);
      if (!target) {
        return yield* failIntegration(input.integration, "resolveTarget", `Unknown ${input.display} target alias: ${input.targetAlias}. ${input.aliasHint}`);
      }
      return input.fromTarget(target, input.targetAlias);
    }
    if (!input.explicitAny && enabled.length === 1) {
      const target = enabled[0]!;
      return input.fromTarget(target, target.alias);
    }
    if (!input.explicitComplete) {
      return yield* failIntegration(input.integration, "resolveTarget", input.missingMessage);
    }
    return input.fromExplicit();
  });

export const previewText = (value: string) => (value.length > 240 ? `${value.slice(0, 240)}...` : value);

export const normalizeBaseUrl = (value: string | undefined, fallback: string) => (value?.trim() || fallback).replace(/\/+$/, "");

export const toAppTransport = (config: { appId: string; appSecret: string; baseUrl: string; enabled: boolean }, defaultBaseUrl: string) => ({
  enabled: config.enabled,
  appId: config.appId.trim(),
  appSecret: config.appSecret.trim(),
  baseUrl: config.baseUrl.trim().length > 0 ? normalizeBaseUrl(config.baseUrl, defaultBaseUrl) : defaultBaseUrl,
});

export const assertAppConfigured = (
  integration: string,
  display: string,
  envVars: string,
  transport: { appId: string; appSecret: string; enabled: boolean }
) =>
  transport.enabled && transport.appId && transport.appSecret
    ? Effect.void
    : failIntegration(
        integration,
        "getEffectiveConfig",
        `${display} integration is not configured. Save app credentials in Settings > ${display} or set ${envVars}.`
      );
