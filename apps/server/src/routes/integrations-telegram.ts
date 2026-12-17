import type { EffectRuntime } from "@neobuni/api/context";
import { AdapterError } from "@neobuni/contracts";
import {
  createConversation,
  createExternalConversationBinding,
  getExternalConversationBinding,
  getMessagingIntegrationByWebhookSecret,
  recordExternalEventReceipt,
  touchExternalConversationBinding,
} from "@neobuni/db";
import { Effect, Option, Schema } from "effect";
import { Hono, type Context as HonoContext } from "hono";

import { TelegramService } from "../integrations/telegram";
import { runExternalMessageTurn } from "../runtime/run-external-message-turn";
import { serverRuntimeFacade } from "../runtime/server-runtime";
import { applyStudyNudgeAction, bindStudyGoalChannel, parseNudgeCallback } from "../study/nudge-actions";
import { applyStudyScoutAction, parseScoutCallback } from "../study/scout-actions";

const telegramUserSchema = Schema.Struct({
  is_bot: Schema.optional(Schema.Boolean),
  username: Schema.optional(Schema.String),
});
const telegramChatSchema = Schema.Struct({
  id: Schema.optional(Schema.Number),
  title: Schema.optional(Schema.String),
  type: Schema.optional(Schema.String),
});
const telegramMessageSchema = Schema.Struct({
  chat: Schema.optional(telegramChatSchema),
  from: Schema.optional(telegramUserSchema),
  message_id: Schema.optional(Schema.Number),
  message_thread_id: Schema.optional(Schema.Number),
  reply_to_message: Schema.optional(
    Schema.Struct({
      from: Schema.optional(telegramUserSchema),
      message_id: Schema.optional(Schema.Number),
    })
  ),
  text: Schema.optional(Schema.String),
});
const telegramUpdateSchema = Schema.Struct({
  callback_query: Schema.optional(
    Schema.Struct({
      data: Schema.optional(Schema.String),
      id: Schema.optional(Schema.String),
      message: Schema.optional(telegramMessageSchema),
    })
  ),
  message: Schema.optional(telegramMessageSchema),
  update_id: Schema.optional(Schema.Number),
});

type TelegramMessage = (typeof telegramMessageSchema)["Type"];
type TelegramUpdate = (typeof telegramUpdateSchema)["Type"];

const TELEGRAM_SECRET_HEADER = "x-telegram-bot-api-secret-token";
const STUDY_START_PREFIX = "bunistudy_";

const readTelegramUpdate = (rawBody: string): TelegramUpdate | null =>
  Option.getOrNull(Schema.decodeUnknownOption(Schema.fromJsonString(telegramUpdateSchema))(rawBody));

const readStudyStartPayload = (text: string | undefined) => {
  const match = (text ?? "").trim().match(/^\/start(?:@[A-Za-z0-9_]+)?\s+(\S+)$/);
  const payload = match?.[1] ?? "";
  return payload.startsWith(STUDY_START_PREFIX) ? payload.slice(STUDY_START_PREFIX.length) : null;
};

const normalizeTelegramUsername = (value: string | null | undefined) => value?.trim().replace(/^@/, "").toLowerCase() ?? "";

const readConfiguredBotUsername = (metadata: Record<string, unknown>) =>
  typeof metadata.botUsername === "string" ? normalizeTelegramUsername(metadata.botUsername) : "";

const readTelegramScopeKey = (message: TelegramMessage) => (typeof message.chat?.id === "number" ? String(message.chat.id) : null);

const readTelegramCommandPrompt = (message: TelegramMessage, configuredBotUsername: string) => {
  const text = message.text?.trim() ?? "";
  const match = text.match(/^\/buni(?:@([A-Za-z0-9_]+))?(?:\s+([\s\S]*))?$/);

  if (!match) {
    return null;
  }

  const targetUsername = normalizeTelegramUsername(match[1]);
  if (configuredBotUsername.length > 0 && targetUsername.length > 0 && targetUsername !== configuredBotUsername) {
    return null;
  }

  return match[2]?.trim() ?? "";
};

const isReplyToConfiguredBot = (message: TelegramMessage, configuredBotUsername: string) => {
  const replyAuthor = message.reply_to_message?.from;
  if (!replyAuthor?.is_bot) {
    return false;
  }

  if (configuredBotUsername.length === 0) {
    return true;
  }

  return normalizeTelegramUsername(replyAuthor.username) === configuredBotUsername;
};

const readTelegramPrompt = (message: TelegramMessage, configuredBotUsername: string) => {
  const commandPrompt = readTelegramCommandPrompt(message, configuredBotUsername);
  if (commandPrompt !== null) {
    return commandPrompt;
  }

  const replyText = message.text?.trim() ?? "";
  return isReplyToConfiguredBot(message, configuredBotUsername) && replyText.length > 0 ? replyText : null;
};

const replyOptions = (message: TelegramMessage) => ({
  ...(typeof message.message_id === "number" ? { replyToMessageId: message.message_id } : {}),
  ...(typeof message.message_thread_id === "number" ? { messageThreadId: message.message_thread_id } : {}),
});

const handleTelegramEvent = Effect.fnUntraced(function* (c: HonoContext) {
  const rawBody = yield* Effect.tryPromise({
    try: () => c.req.raw.clone().text(),
    catch: (cause) => new AdapterError({ operation: "readTelegramWebhookBody", message: "Failed to read Telegram webhook body", cause }),
  });
  const update = readTelegramUpdate(rawBody);

  if (!update) {
    return c.json({ error: "Invalid JSON body" }, 400);
  }

  const secretToken = c.req.header(TELEGRAM_SECRET_HEADER)?.trim() ?? "";
  const integration = secretToken.length > 0 ? yield* getMessagingIntegrationByWebhookSecret("telegram", secretToken) : null;

  if (!integration) {
    return c.json({ error: "Telegram integration not configured" }, 404);
  }

  if (typeof update.update_id !== "number") {
    return c.json({ error: "Telegram update is missing update_id" }, 400);
  }

  const receipt = yield* recordExternalEventReceipt({
    eventId: String(update.update_id),
    platform: "telegram",
    profileId: integration.profileId,
  });

  if (!receipt.inserted) {
    return c.json({ ok: true, duplicate: true }, 200);
  }

  const telegram = yield* TelegramService;
  const message = update.message;
  const callback = update.callback_query;

  if (callback) {
    if (typeof callback.id !== "string") {
      return c.json({ ignored: true, ok: true }, 200);
    }
    const data = typeof callback.data === "string" ? callback.data : "";
    const parsed = parseNudgeCallback(data);
    const parsedScout = parsed ? null : parseScoutCallback(data);
    if (!(parsed || parsedScout)) {
      return c.json({ ignored: true, ok: true }, 200);
    }
    const result = parsed
      ? yield* applyStudyNudgeAction({
          action: parsed.action,
          profileId: integration.profileId,
          sessionId: parsed.sessionId,
        })
      : yield* applyStudyScoutAction({
          action: parsedScout?.action ?? "skip",
          digestId: parsedScout?.digestId ?? "",
          index: parsedScout?.index ?? 0,
          profileId: integration.profileId,
        });
    yield* telegram.answerCallbackQuery(integration.profileId, {
      callbackQueryId: callback.id,
      text: result?.ack ?? "这条提醒已经失效",
    });
    const callbackChatId = callback.message?.chat?.id;
    const callbackMessageId = callback.message?.message_id;
    if (result && typeof callbackChatId === "number" && typeof callbackMessageId === "number") {
      yield* telegram.editMessageText(integration.profileId, {
        messageId: String(callbackMessageId),
        targetId: String(callbackChatId),
        text: result.text,
      });
    }
    return c.json({ acted: result !== null, ok: true }, 200);
  }

  if (!message) {
    return c.json({ ok: true, ignored: true }, 200);
  }

  const scopeKey = readTelegramScopeKey(message);
  if (!scopeKey) {
    return c.json({ ok: true, ignored: true }, 200);
  }

  const studyGoalId = readStudyStartPayload(message.text);
  if (studyGoalId) {
    const bound = yield* bindStudyGoalChannel({
      chatId: scopeKey,
      goalId: studyGoalId,
      profileId: integration.profileId,
    });
    yield* telegram.sendMessage(integration.profileId, {
      message: {
        text: bound?.bound ? "已绑定。学习时段前会在这里提醒你，按钮可以直接开始或改期。" : "没有找到这个学习目标，请先在 Buni 里生成计划。",
        type: "text",
      },
      targetId: scopeKey,
    });
    return c.json({ ok: true, bound: bound?.bound ?? false }, 200);
  }

  const latestUserText = readTelegramPrompt(message, readConfiguredBotUsername(integration.metadata));
  if (latestUserText === null) {
    return c.json({ ok: true, ignored: true }, 200);
  }

  if (latestUserText.length === 0) {
    yield* telegram.sendMessage(integration.profileId, {
      message: { type: "text", text: "Please provide a prompt for /buni." },
      targetId: scopeKey,
      ...replyOptions(message),
    });
    return c.json({ ok: true }, 200);
  }

  const bindingScope = {
    platform: "telegram" as const,
    profileId: integration.profileId,
    scopeKey,
    scopeType: "telegram_chat" as const,
  };
  const existingBinding = yield* getExternalConversationBinding(bindingScope);
  const conversationId =
    existingBinding?.conversationId ??
    (yield* createConversation(integration.profileId, {
      hidden: true,
      modelKey: "default",
      title: `[telegram] ${scopeKey}`,
    })).id;

  if (!existingBinding) {
    yield* createExternalConversationBinding({
      ...bindingScope,
      conversationId,
    });
  }

  yield* touchExternalConversationBinding({
    ...bindingScope,
    lastInboundAt: new Date().toISOString(),
  });

  const runtimeResult = yield* runExternalMessageTurn({
    clientTimezone: null,
    conversationId,
    externalThreadId: String(update.update_id),
    latestUserText,
    platform: "telegram",
    profileId: integration.profileId,
  });

  yield* telegram.sendMessage(integration.profileId, {
    message: {
      text: runtimeResult.assistantText.length > 0 ? runtimeResult.assistantText : "I could not produce a reply.",
      type: "text",
    },
    targetId: scopeKey,
    ...replyOptions(message),
  });

  return c.json({ ok: true }, 200);
});

const createTelegramIntegrationRoutes = ({ runtime = serverRuntimeFacade }: { runtime?: EffectRuntime } = {}) =>
  new Hono().post("/events", async (c) => runtime.runPromise(handleTelegramEvent(c)));

const telegramIntegrationRoutes = createTelegramIntegrationRoutes();

export { createTelegramIntegrationRoutes, readStudyStartPayload, telegramIntegrationRoutes };
