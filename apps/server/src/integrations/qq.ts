import type { QqConfig, QqConfigInput, QqMessagePayload, QqTargetConfigInput, QqTargetType } from "@neobuni/contracts";
import { Database, getStoredQqConfig, upsertQqConfig } from "@neobuni/db";
import { Context, Effect, Layer, Schema } from "effect";

import { HttpClient, type HttpClientShape } from "../effect/http";
import {
  decodeTargets,
  makeCachedTokenFetcher,
  makeProfileConfigOps,
  makeTokenCache,
  postJsonInit,
  requestIntegrationJson,
  type ServiceError,
  trimmedNonEmptyString,
  unknownToTrimmedStringOrNull,
} from "./internal";
import { assertAppConfigured, type ConfigMethods, normalizeBaseUrl, resolveTargetByAliasOrPair, toAppTransport } from "./messaging-common";

interface SendQqMessageInput {
  eventId?: string;
  message: QqMessagePayload;
  msgId?: string;
  msgSeq?: number;
  targetAlias?: string;
  targetId?: string;
  targetType?: QqTargetType;
}
interface SendQqMessageResult {
  delivered: boolean;
  deliveryMode: "active" | "passive";
  messageId: string | null;
  messageType: "text";
  preview: string;
  target: { alias: string | null; targetType: QqTargetType; targetId: string };
}
interface QqTargetSummary {
  alias: string;
  label: string | null;
  targetIdPreview: string;
  targetType: QqTargetType;
}
interface QqServiceShape extends ConfigMethods<QqConfig, QqConfigInput, QqTargetSummary> {
  sendMessage: (profileId: string, input: SendQqMessageInput) => Effect.Effect<SendQqMessageResult, ServiceError>;
}
interface QqIntegrationConfig {
  readonly appId?: string;
  readonly appSecret?: string;
  readonly baseUrl?: string;
  readonly maxRetries?: number;
  readonly targetsJson?: string;
  readonly timeoutMs?: number;
}
type QqServiceError = ServiceError;
interface QqTransportConfig {
  appId: string;
  appSecret: string;
  baseUrl: string;
  enabled: boolean;
}

const QQ_ACCESS_TOKEN_URL = "https://bots.qq.com/app/getAppAccessToken";
const DEFAULT_BASE_URL = "https://api.sgroup.qq.com";
const targetTypeSchema = Schema.Literals(["group_openid", "user_openid"]);
const targetEntrySchema = Schema.Struct({
  enabled: Schema.optional(Schema.Boolean),
  label: unknownToTrimmedStringOrNull,
  targetId: trimmedNonEmptyString,
  targetType: targetTypeSchema,
});
const tokenResponseSchema = Schema.Struct({
  access_token: Schema.optional(Schema.String),
  expires_in: Schema.optional(Schema.Union([Schema.Number, Schema.String])),
});
const sendResponseSchema = Schema.Struct({ id: Schema.optional(Schema.String) });

const previewTargetId = (value: string) => (value.length <= 10 ? value : `${value.slice(0, 4)}...${value.slice(-4)}`);

const parseQqTargets = (value: string | undefined): QqTargetConfigInput[] =>
  decodeTargets(value, targetEntrySchema, (alias, target) => ({
    alias,
    label: target.label ?? "",
    targetType: target.targetType,
    targetId: target.targetId,
    enabled: target.enabled ?? true,
  }));

const createQqConfig = (profileId: string, input?: Partial<QqConfig>): QqConfig => {
  const now = new Date().toISOString();
  return {
    id: "qq-config-default",
    profileId,
    source: "default",
    enabled: false,
    appId: "",
    appSecret: "",
    baseUrl: "",
    targets: [],
    createdAt: now,
    updatedAt: now,
    ...input,
  };
};

const buildMessagePayload = (input: SendQqMessageInput) => {
  const deliveryMode = input.eventId || input.msgId ? ("passive" as const) : ("active" as const);
  const text = input.message.text;
  return {
    body: {
      content: text,
      msg_type: 0,
      ...(input.eventId ? { event_id: input.eventId } : {}),
      ...(input.msgId ? { msg_id: input.msgId } : {}),
      ...(input.msgSeq ? { msg_seq: input.msgSeq } : {}),
    },
    deliveryMode,
    messageType: "text" as const,
    preview: text.length > 240 ? `${text.slice(0, 240)}...` : text,
  };
};

const buildMessageUrl = (transport: QqTransportConfig, target: { targetType: QqTargetType; targetId: string }) =>
  target.targetType === "group_openid"
    ? `${transport.baseUrl}/v2/groups/${encodeURIComponent(target.targetId)}/messages`
    : `${transport.baseUrl}/v2/users/${encodeURIComponent(target.targetId)}/messages`;

const makeQqService = (config: QqIntegrationConfig, database: Database["Service"], http: HttpClientShape) =>
  Effect.gen(function* () {
    const envTargets = parseQqTargets(config.targetsJson);
    const requestOptions = { timeoutMs: config.timeoutMs ?? 30_000, maxRetries: config.maxRetries ?? 3 };
    const tokenCache = yield* makeTokenCache();
    const ops = makeProfileConfigOps<QqConfig, QqConfig, QqConfigInput>(database, {
      integration: "qq",
      label: "QQ",
      load: (profileId) => getStoredQqConfig(profileId),
      save: (profileId, input) => upsertQqConfig(profileId, input),
      fromStored: (_profileId, stored) => stored,
      fromEnv: (profileId) => {
        const appId = config.appId?.trim() ?? "";
        const appSecret = config.appSecret?.trim() ?? "";
        const baseUrl = normalizeBaseUrl(config.baseUrl, "");
        if (!(appId || appSecret || baseUrl) && envTargets.length === 0) {
          return null;
        }
        return createQqConfig(profileId, {
          source: "env",
          enabled: appId.length > 0 && appSecret.length > 0,
          appId,
          appSecret,
          baseUrl,
          targets: envTargets,
        });
      },
      empty: (profileId) => createQqConfig(profileId),
    });

    const transportFor = (effective: QqConfig): QqTransportConfig => toAppTransport(effective, DEFAULT_BASE_URL);
    const assertConfigured = (transport: QqTransportConfig) => assertAppConfigured("qq", "QQ", "NEOBUNI_QQ_APP_ID and NEOBUNI_QQ_APP_SECRET", transport);

    const getCachedToken = makeCachedTokenFetcher({
      cache: tokenCache,
      http,
      integration: "qq",
      operation: "getAccessToken",
      requestOptions,
      schema: tokenResponseSchema,
      request: (transport) => ({
        url: QQ_ACCESS_TOKEN_URL,
        body: { appId: transport.appId, clientSecret: transport.appSecret },
      }),
      read: (json) => ({ token: json.access_token, expiresInSeconds: json.expires_in }),
      missingMessage: "QQ access token response was missing access_token.",
    });

    const sendMessage = Effect.fnUntraced(function* (profileId: string, input: SendQqMessageInput): Effect.fn.Return<SendQqMessageResult, ServiceError> {
      const effective = yield* ops.getEffective(profileId);
      const transport = transportFor(effective);
      yield* assertConfigured(transport);
      const target = yield* resolveTargetByAliasOrPair<QqConfig["targets"][number], { alias: string | null; targetType: QqTargetType; targetId: string }>({
        integration: "qq",
        display: "QQ",
        targets: effective.targets,
        targetAlias: input.targetAlias,
        explicitAny: Boolean(input.targetType || input.targetId),
        explicitComplete: Boolean(input.targetType && input.targetId),
        aliasHint: "Configure a target alias in Settings > QQ or pass an explicit targetType plus targetId.",
        missingMessage:
          "send_qq_message requires targetAlias or explicit targetType plus targetId. If exactly one QQ target is enabled, omitting all target fields will use it automatically.",
        fromTarget: (item, alias) => ({ alias, targetType: item.targetType, targetId: item.targetId }),
        fromExplicit: () => ({ alias: null, targetType: input.targetType!, targetId: input.targetId! }),
      });
      const messagePayload = buildMessagePayload(input);
      const token = yield* getCachedToken(profileId, transport);
      const json = yield* requestIntegrationJson(
        http,
        sendResponseSchema,
        buildMessageUrl(transport, target),
        postJsonInit(messagePayload.body, { Authorization: `QQBot ${token}` }),
        "qq",
        "sendMessage",
        requestOptions
      );
      return {
        delivered: true,
        messageId: json.id ?? null,
        target,
        deliveryMode: messagePayload.deliveryMode,
        messageType: messagePayload.messageType,
        preview: messagePayload.preview,
      };
    });

    const listTargets = Effect.fnUntraced(function* (profileId: string) {
      const effective = yield* ops.getEffective(profileId);
      return effective.targets
        .filter((target) => target.enabled)
        .map((target) => ({
          alias: target.alias,
          label: target.label.trim().length > 0 ? target.label : null,
          targetType: target.targetType,
          targetIdPreview: previewTargetId(target.targetId),
        }));
    });

    return QqService.of({ getEffectiveConfig: ops.getEffective, listTargets, saveConfig: ops.save, sendMessage });
  });

export class QqService extends Context.Service<QqService, QqServiceShape>()("@neobuni/server/integrations/QqService") {
  static readonly layerFromConfig = (config: QqIntegrationConfig): Layer.Layer<QqService, never, Database | HttpClient> =>
    Layer.effect(
      QqService,
      Effect.gen(function* () {
        return yield* makeQqService(config, yield* Database, yield* HttpClient);
      })
    );
  static readonly layer = Layer.effect(
    QqService,
    Effect.gen(function* () {
      return yield* makeQqService(
        {
          appId: process.env.NEOBUNI_QQ_APP_ID?.trim() ?? "",
          appSecret: process.env.NEOBUNI_QQ_APP_SECRET?.trim() ?? "",
          baseUrl: process.env.NEOBUNI_QQ_BASE_URL?.trim() ?? "",
          targetsJson: process.env.NEOBUNI_QQ_TARGETS_JSON,
        },
        yield* Database,
        yield* HttpClient
      );
    })
  );
}

export type { QqIntegrationConfig, QqServiceError, QqServiceShape, QqTargetSummary, SendQqMessageInput, SendQqMessageResult };
export { previewTargetId };
