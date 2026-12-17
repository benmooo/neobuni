import {
  listChannelTargetsDef,
  listFeishuDeliveryLogsDef,
  listFeishuTargetsDef,
  listQqTargetsDef,
  sendChannelMessageDef,
  sendChatMessageDef,
  sendFeishuMessageDef,
  sendQqMessageDef,
} from "@neobuni/contracts";
import { createMessage, getConversation } from "@neobuni/db";
import { Effect } from "effect";

import { FeishuService } from "../integrations/feishu";
import { FeishuToolSuiteService } from "../integrations/feishu-tool-suite";
import { MessagingService } from "../integrations/messaging";
import { QqService } from "../integrations/qq";
import { appendToolEvent, defineTool, failNotFound } from "./execute-tool";
import type { ServerToolContext } from "./types";

const createListChannelTargetsTool = (context: ServerToolContext) =>
  defineTool(
    context,
    listChannelTargetsDef,
    Effect.fnUntraced(function* (input) {
      const messaging = yield* MessagingService;
      const result = yield* messaging.listChannelTargets(context.profileId, input.platform);
      yield* appendToolEvent(context, "tool.list_channel_targets", { platform: input.platform ?? null, count: result.count });
      return result;
    })
  );

const createSendChannelMessageTool = (context: ServerToolContext) =>
  defineTool(
    context,
    sendChannelMessageDef,
    Effect.fnUntraced(function* (input) {
      const messaging = yield* MessagingService;
      const result = yield* messaging.sendChannelMessage(context.profileId, input);
      yield* appendToolEvent(context, "tool.send_channel_message", {
        platform: result.target.platform,
        targetAlias: result.target.targetAlias,
        targetId: result.target.targetId,
        messageId: result.messageId,
        preview: result.preview,
      });
      return result;
    })
  );

const createSendChatMessageTool = (context: ServerToolContext) =>
  defineTool(
    context,
    sendChatMessageDef,
    Effect.fnUntraced(function* (input) {
      const conversation = yield* getConversation(input.conversationId, { includeHidden: true });
      if (!conversation || conversation.profileId !== context.profileId) {
        return yield* failNotFound("conversation", input.conversationId, "Conversation not found.");
      }
      const message = yield* createMessage(input.conversationId, {
        turnId: context.turnId,
        role: "assistant",
        kind: "event",
        content: input.message,
        metadata: { source: "tool.send_chat_message", taskExecution: context.conversationId === null ? "headless" : "interactive" },
      });
      const preview = input.message.length <= 200 ? input.message : `${input.message.slice(0, 200)}...`;
      yield* appendToolEvent(context, "tool.send_chat_message", { conversationId: input.conversationId, messageId: message.id, preview });
      return { delivered: true, messageId: message.id, conversationId: input.conversationId, preview };
    })
  );

const createSendFeishuMessageTool = (context: ServerToolContext) =>
  defineTool(
    context,
    sendFeishuMessageDef,
    Effect.fnUntraced(function* (input) {
      const feishu = yield* FeishuService;
      const result = yield* feishu.sendMessage(context.profileId, {
        targetAlias: input.targetAlias,
        receiveIdType: input.receiveIdType,
        receiveId: input.receiveId,
        message: input.message,
      });
      yield* appendToolEvent(context, "tool.send_feishu_message", {
        targetAlias: result.target.alias,
        receiveIdType: result.target.receiveIdType,
        receiveId: result.target.receiveId,
        messageId: result.messageId,
        messageType: result.messageType,
        preview: result.preview,
      });
      return result;
    })
  );

const createSendQqMessageTool = (context: ServerToolContext) =>
  defineTool(
    context,
    sendQqMessageDef,
    Effect.fnUntraced(function* (input) {
      const qq = yield* QqService;
      const result = yield* qq.sendMessage(context.profileId, input);
      yield* appendToolEvent(context, "tool.send_qq_message", {
        targetAlias: result.target.alias,
        targetType: result.target.targetType,
        targetId: result.target.targetId,
        messageId: result.messageId,
        messageType: result.messageType,
        deliveryMode: result.deliveryMode,
        preview: result.preview,
      });
      return result;
    })
  );

const createListQqTargetsTool = (context: ServerToolContext) =>
  defineTool(
    context,
    listQqTargetsDef,
    Effect.fnUntraced(function* () {
      const qq = yield* QqService;
      const items = yield* qq.listTargets(context.profileId);
      const result = { count: items.length, items };
      yield* appendToolEvent(context, "tool.list_qq_targets", { count: result.count });
      return result;
    })
  );

const createListFeishuTargetsTool = (context: ServerToolContext) =>
  defineTool(
    context,
    listFeishuTargetsDef,
    Effect.fnUntraced(function* () {
      const toolSuite = yield* FeishuToolSuiteService;
      const result = yield* toolSuite.listTargetsFromRequest({ profileId: context.profileId });
      yield* appendToolEvent(context, "tool.list_feishu_targets", { count: result.count });
      return result;
    })
  );

const createListFeishuDeliveryLogsTool = (context: ServerToolContext) =>
  defineTool(
    context,
    listFeishuDeliveryLogsDef,
    Effect.fnUntraced(function* (input) {
      const toolSuite = yield* FeishuToolSuiteService;
      const result = yield* toolSuite.listDeliveryLogsFromRequest({ profileId: context.profileId, request: input });
      yield* appendToolEvent(context, "tool.list_feishu_delivery_logs", { count: result.count, targetAlias: input.targetAlias ?? null });
      return result;
    })
  );

export {
  createListChannelTargetsTool,
  createListFeishuDeliveryLogsTool,
  createListFeishuTargetsTool,
  createListQqTargetsTool,
  createSendChannelMessageTool,
  createSendChatMessageTool,
  createSendFeishuMessageTool,
  createSendQqMessageTool,
};
