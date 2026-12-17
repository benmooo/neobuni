import type { ChannelMessagePayload, TelegramMessagingConfig, TelegramMessagingConfigInput } from "@neobuni/contracts";
import { Database } from "@neobuni/db";
import { Context, Effect, Layer, Schema } from "effect";

import { HttpClient, type HttpClientShape } from "../effect/http";
import { failIntegration, postJsonInit, requestIntegration, requestIntegrationJsonOrNull, type ServiceError } from "./internal";
import {
  assertChannelConfigured,
  type ChannelConfig,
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

interface TelegramResolvedTarget {
  messageThreadId: number | null;
  platform: "telegram";
  targetAlias: string | null;
  targetId: string;
}
interface TelegramInlineKeyboardButton {
  callback_data: string;
  text: string;
}
interface TelegramInlineKeyboardMarkup {
  inline_keyboard: TelegramInlineKeyboardButton[][];
}
interface SendTelegramMessageInput {
  message: ChannelMessagePayload;
  messageThreadId?: number | null;
  replyMarkup?: TelegramInlineKeyboardMarkup;
  replyToMessageId?: number;
  targetAlias?: string;
  targetId?: string;
}
interface SendTelegramMessageResult {
  delivered: boolean;
  messageId: string | null;
  preview: string;
  target: Omit<TelegramResolvedTarget, "messageThreadId">;
}
interface TelegramServiceShape extends ConfigMethods<TelegramMessagingConfig, TelegramMessagingConfigInput> {
  answerCallbackQuery: (profileId: string, input: { callbackQueryId: string; text?: string }) => Effect.Effect<void, ServiceError>;
  editMessageText: (
    profileId: string,
    input: {
      messageId: string;
      replyMarkup?: TelegramInlineKeyboardMarkup;
      targetId: string;
      text: string;
    }
  ) => Effect.Effect<void, ServiceError>;
  sendMessage: (profileId: string, input: SendTelegramMessageInput) => Effect.Effect<SendTelegramMessageResult, ServiceError>;
}

type TelegramTargetSummary = ChannelTargetSummary;
type TelegramServiceError = ServiceError;
type TelegramIntegrationConfig = ChannelEnvConfig;
interface TelegramFetchInit extends RequestInit {
  proxy?: string;
}

const DEFAULT_API_BASE_URL = "https://api.telegram.org";
const sendResponseSchema = Schema.Struct({
  result: Schema.optional(Schema.Struct({ message_id: Schema.optional(Schema.Union([Schema.Number, Schema.String])) })),
});

const withProxy = (init: RequestInit, proxyUrl: string | undefined): RequestInit => {
  const proxy = proxyUrl?.trim() ?? "";
  if (proxy.length === 0) {
    return init;
  }
  const proxied: TelegramFetchInit = { ...init, proxy };
  return proxied;
};

const readMessageThreadIdFromMetadata = (metadata: Record<string, unknown>) => {
  const value = metadata.messageThreadId;
  return typeof value === "number" && Number.isInteger(value) ? value : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : null;
};

const makeTelegramService = (config: ChannelEnvConfig, database: Database["Service"], http: HttpClientShape) =>
  Effect.gen(function* () {
    const ops = makeChannelConfigOps("telegram", database, config);
    const apiBaseUrl = normalizeBaseUrl(config.apiBaseUrl, DEFAULT_API_BASE_URL);
    const requestOptions = { timeoutMs: config.timeoutMs ?? 30_000, maxRetries: config.maxRetries ?? 3 };
    const assertConfigured = (value: ChannelConfig) => assertChannelConfigured("telegram", "Telegram", "NEOBUNI_TELEGRAM_BOT_TOKEN", value);

    const sendMessage = Effect.fnUntraced(function* (
      profileId: string,
      input: SendTelegramMessageInput
    ): Effect.fn.Return<SendTelegramMessageResult, ServiceError> {
      if (input.message.type !== "text") {
        return yield* failIntegration("telegram", "sendMessage", "Telegram Phase 1 only supports text messages.");
      }
      const effective = yield* ops.getEffective(profileId);
      yield* assertConfigured(effective);
      const resolved = yield* resolveChannelTarget("telegram", "Telegram", effective, input);
      const messageThreadId = input.messageThreadId ?? readMessageThreadIdFromMetadata(resolved.metadata);
      const body = {
        chat_id: resolved.targetId,
        text: input.message.text,
        ...(messageThreadId === null ? {} : { message_thread_id: messageThreadId }),
        ...(input.replyMarkup === undefined ? {} : { reply_markup: input.replyMarkup }),
        ...(input.replyToMessageId === undefined ? {} : { reply_parameters: { message_id: input.replyToMessageId } }),
      };
      const payload = yield* requestIntegrationJsonOrNull(
        http,
        sendResponseSchema,
        `${apiBaseUrl}/bot${effective.botToken}/sendMessage`,
        withProxy(postJsonInit(body), config.proxyUrl),
        "telegram",
        "sendMessage",
        requestOptions
      );
      const rawMessageId = payload?.result?.message_id;
      return {
        delivered: true,
        messageId: rawMessageId === undefined || rawMessageId === null ? null : String(rawMessageId),
        target: { platform: "telegram", targetAlias: resolved.targetAlias, targetId: resolved.targetId },
        preview: previewText(input.message.text),
      };
    });

    const callProfileApi = Effect.fnUntraced(function* (profileId: string, method: string, payload: Record<string, unknown>, operation: string) {
      const effective = yield* ops.getEffective(profileId);
      yield* assertConfigured(effective);
      yield* requestIntegration(
        http,
        `${apiBaseUrl}/bot${effective.botToken}/${method}`,
        withProxy(postJsonInit(payload), config.proxyUrl),
        "telegram",
        operation,
        requestOptions
      );
    });

    const listTargets = Effect.fnUntraced(function* (profileId: string) {
      return channelTargetSummaries("telegram", yield* ops.getEffective(profileId));
    });

    return TelegramService.of({
      answerCallbackQuery: (profileId, input) =>
        callProfileApi(
          profileId,
          "answerCallbackQuery",
          { callback_query_id: input.callbackQueryId, ...(input.text === undefined ? {} : { text: input.text }) },
          "answerCallbackQuery"
        ),
      editMessageText: (profileId, input) =>
        callProfileApi(
          profileId,
          "editMessageText",
          {
            chat_id: input.targetId,
            message_id: input.messageId,
            text: input.text,
            ...(input.replyMarkup === undefined ? {} : { reply_markup: input.replyMarkup }),
          },
          "editMessageText"
        ),
      getEffectiveConfig: ops.getEffective,
      listTargets,
      saveConfig: ops.save,
      sendMessage,
    });
  });

export class TelegramService extends Context.Service<TelegramService, TelegramServiceShape>()("@neobuni/server/integrations/TelegramService") {
  static readonly layerFromConfig = (config: ChannelEnvConfig): Layer.Layer<TelegramService, never, Database | HttpClient> =>
    Layer.effect(
      TelegramService,
      Effect.gen(function* () {
        return yield* makeTelegramService(config, yield* Database, yield* HttpClient);
      })
    );
  static readonly layer = Layer.effect(
    TelegramService,
    Effect.gen(function* () {
      return yield* makeTelegramService(readChannelEnvFromProcess("telegram"), yield* Database, yield* HttpClient);
    })
  );
}

export type {
  SendTelegramMessageInput,
  SendTelegramMessageResult,
  TelegramInlineKeyboardButton,
  TelegramInlineKeyboardMarkup,
  TelegramIntegrationConfig,
  TelegramResolvedTarget,
  TelegramServiceError,
  TelegramServiceShape,
  TelegramTargetSummary,
};
export { readMessageThreadIdFromMetadata, withProxy as withTelegramProxy };
