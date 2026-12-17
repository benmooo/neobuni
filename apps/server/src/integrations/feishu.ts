import type { FeishuConfig, FeishuConfigInput, FeishuMessagePayload, FeishuReceiveIdType, FeishuTargetConfigInput } from "@neobuni/contracts";
import { Database, getStoredFeishuConfig, upsertFeishuConfig } from "@neobuni/db";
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

interface SendFeishuMessageInput {
  message: FeishuMessagePayload;
  receiveId?: string;
  receiveIdType?: FeishuReceiveIdType;
  targetAlias?: string;
}
interface SendFeishuMessageResult {
  delivered: boolean;
  messageId: string | null;
  messageType: "text" | "card";
  preview: string;
  target: { alias: string | null; receiveIdType: FeishuReceiveIdType; receiveId: string };
}
interface FeishuTargetSummary {
  alias: string;
  label: string | null;
  receiveIdPreview: string;
  receiveIdType: FeishuReceiveIdType;
}
interface FeishuServiceShape extends ConfigMethods<FeishuConfig, FeishuConfigInput, FeishuTargetSummary> {
  getTenantAccessToken: (profileId: string) => Effect.Effect<string, ServiceError>;
  sendMessage: (profileId: string, input: SendFeishuMessageInput) => Effect.Effect<SendFeishuMessageResult, ServiceError>;
}
interface FeishuIntegrationConfig {
  readonly appId?: string;
  readonly appSecret?: string;
  readonly baseUrl?: string;
  readonly maxRetries?: number;
  readonly targetsJson?: string;
  readonly timeoutMs?: number;
}
type FeishuServiceError = ServiceError;

const DEFAULT_BASE_URL = "https://open.feishu.cn/open-apis";
const receiveIdTypeSchema = Schema.Literals(["chat_id", "open_id", "user_id", "union_id", "email"]);
const targetEntrySchema = Schema.Struct({
  enabled: Schema.optional(Schema.Boolean),
  label: unknownToTrimmedStringOrNull,
  receiveId: trimmedNonEmptyString,
  receiveIdType: receiveIdTypeSchema,
});
const tokenResponseSchema = Schema.Struct({
  expire: Schema.optional(Schema.Union([Schema.Number, Schema.String])),
  msg: Schema.optional(Schema.String),
  tenant_access_token: Schema.optional(Schema.String),
});
const sendResponseSchema = Schema.Struct({
  data: Schema.optional(Schema.Struct({ message_id: Schema.optional(Schema.String) })),
  msg: Schema.optional(Schema.String),
});

const parseFeishuTargets = (value: string | undefined): FeishuTargetConfigInput[] =>
  decodeTargets(value, targetEntrySchema, (alias, target) => ({
    alias,
    label: target.label ?? "",
    receiveIdType: target.receiveIdType,
    receiveId: target.receiveId,
    enabled: target.enabled ?? true,
  }));

const previewReceiveId = (value: string) => (value.length <= 10 ? value : `${value.slice(0, 4)}...${value.slice(-4)}`);

const createFeishuConfig = (profileId: string, input?: Partial<FeishuConfig>): FeishuConfig => {
  const now = new Date().toISOString();
  return {
    id: "feishu-config-default",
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

const buildMessagePayload = (message: FeishuMessagePayload) => {
  const isText = message.type === "text";
  const text = isText ? message.text : message.fallbackText;
  return {
    msgType: isText ? ("text" as const) : ("interactive" as const),
    content: JSON.stringify(isText ? { text: message.text } : message.card),
    messageType: isText ? ("text" as const) : ("card" as const),
    preview: text.length > 240 ? `${text.slice(0, 240)}...` : text,
  };
};

const makeFeishuService = (config: FeishuIntegrationConfig, database: Database["Service"], http: HttpClientShape) =>
  Effect.gen(function* () {
    const envTargets = parseFeishuTargets(config.targetsJson);
    const requestOptions = { timeoutMs: config.timeoutMs ?? 30_000, maxRetries: config.maxRetries ?? 3 };
    const tokenCache = yield* makeTokenCache();
    const ops = makeProfileConfigOps<FeishuConfig, FeishuConfig, FeishuConfigInput>(database, {
      integration: "feishu",
      label: "Feishu",
      load: (profileId) => getStoredFeishuConfig(profileId),
      save: (profileId, input) => upsertFeishuConfig(profileId, input),
      fromStored: (_profileId, stored) => stored,
      fromEnv: (profileId) => {
        const appId = config.appId?.trim() ?? "";
        const appSecret = config.appSecret?.trim() ?? "";
        const baseUrl = normalizeBaseUrl(config.baseUrl, "");
        if (!(appId || appSecret || baseUrl) && envTargets.length === 0) {
          return null;
        }
        return createFeishuConfig(profileId, {
          source: "env",
          enabled: appId.length > 0 && appSecret.length > 0,
          appId,
          appSecret,
          baseUrl,
          targets: envTargets,
        });
      },
      empty: (profileId) => createFeishuConfig(profileId),
    });

    const getCachedToken = makeCachedTokenFetcher({
      cache: tokenCache,
      http,
      integration: "feishu",
      operation: "getAccessToken",
      requestOptions,
      schema: tokenResponseSchema,
      request: (transport) => ({
        url: `${transport.baseUrl}/auth/v3/tenant_access_token/internal`,
        body: { app_id: transport.appId, app_secret: transport.appSecret },
      }),
      read: (json) => ({
        token: json.tenant_access_token,
        expiresInSeconds: json.expire,
        message: json.msg,
      }),
      missingMessage: "Feishu tenant access token response was missing token.",
    });

    const transportFor = (effective: FeishuConfig) => toAppTransport(effective, DEFAULT_BASE_URL);
    const assertConfigured = (transport: ReturnType<typeof transportFor>) =>
      assertAppConfigured("feishu", "Feishu", "NEOBUNI_FEISHU_APP_ID and NEOBUNI_FEISHU_APP_SECRET", transport);

    const getTenantAccessToken = Effect.fnUntraced(function* (profileId: string) {
      const effective = yield* ops.getEffective(profileId);
      const transport = transportFor(effective);
      yield* assertConfigured(transport);
      return yield* getCachedToken(profileId, transport);
    });

    const sendMessage = Effect.fnUntraced(function* (
      profileId: string,
      input: SendFeishuMessageInput
    ): Effect.fn.Return<SendFeishuMessageResult, ServiceError> {
      const effective = yield* ops.getEffective(profileId);
      const transport = transportFor(effective);
      yield* assertConfigured(transport);
      const target = yield* resolveTargetByAliasOrPair<
        FeishuConfig["targets"][number],
        { alias: string | null; receiveIdType: FeishuReceiveIdType; receiveId: string }
      >({
        integration: "feishu",
        display: "Feishu",
        targets: effective.targets,
        targetAlias: input.targetAlias,
        explicitAny: Boolean(input.receiveIdType || input.receiveId),
        explicitComplete: Boolean(input.receiveIdType && input.receiveId),
        aliasHint: "Configure a target alias in Settings > Feishu or pass an explicit receiveIdType plus receiveId.",
        missingMessage:
          "send_feishu_message requires targetAlias or explicit receiveIdType plus receiveId. If exactly one Feishu target is enabled, omitting all target fields will use it automatically.",
        fromTarget: (item, alias) => ({ alias, receiveIdType: item.receiveIdType, receiveId: item.receiveId }),
        fromExplicit: () => ({ alias: null, receiveIdType: input.receiveIdType!, receiveId: input.receiveId! }),
      });
      const messagePayload = buildMessagePayload(input.message);
      const token = yield* getCachedToken(profileId, transport);
      const json = yield* requestIntegrationJson(
        http,
        sendResponseSchema,
        `${transport.baseUrl}/im/v1/messages?receive_id_type=${encodeURIComponent(target.receiveIdType)}`,
        postJsonInit({ receive_id: target.receiveId, msg_type: messagePayload.msgType, content: messagePayload.content }, { Authorization: `Bearer ${token}` }),
        "feishu",
        "sendMessage",
        requestOptions
      );
      return {
        delivered: true,
        messageId: json.data?.message_id ?? null,
        target,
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
          receiveIdType: target.receiveIdType,
          receiveIdPreview: previewReceiveId(target.receiveId),
        }));
    });

    return FeishuService.of({
      getEffectiveConfig: ops.getEffective,
      getTenantAccessToken,
      listTargets,
      saveConfig: ops.save,
      sendMessage,
    });
  });

export class FeishuService extends Context.Service<FeishuService, FeishuServiceShape>()("@neobuni/server/integrations/FeishuService") {
  static readonly layerFromConfig = (config: FeishuIntegrationConfig): Layer.Layer<FeishuService, never, Database | HttpClient> =>
    Layer.effect(
      FeishuService,
      Effect.gen(function* () {
        return yield* makeFeishuService(config, yield* Database, yield* HttpClient);
      })
    );
  static readonly layer = Layer.effect(
    FeishuService,
    Effect.gen(function* () {
      return yield* makeFeishuService(
        {
          appId: process.env.NEOBUNI_FEISHU_APP_ID?.trim() ?? "",
          appSecret: process.env.NEOBUNI_FEISHU_APP_SECRET?.trim() ?? "",
          baseUrl: process.env.NEOBUNI_FEISHU_BASE_URL?.trim() ?? "",
          targetsJson: process.env.NEOBUNI_FEISHU_TARGETS_JSON,
        },
        yield* Database,
        yield* HttpClient
      );
    })
  );
}

export type { FeishuIntegrationConfig, FeishuServiceError, FeishuServiceShape, FeishuTargetSummary, SendFeishuMessageInput, SendFeishuMessageResult };
export { previewReceiveId };
