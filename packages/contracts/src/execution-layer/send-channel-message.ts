import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";
import * as channel from "./channel-target";

export const channelMessagePayloadSchema = Schema.Struct({
  type: Schema.Literal("text"),
  text: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(20_000)),
});
export const sendChannelMessageInputSchema = Schema.Struct({
  platform: Schema.optional(channel.channelPlatformSchema),
  targetAlias: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120))),
  targetId: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(300))),
  message: channelMessagePayloadSchema,
});
export const sendChannelMessageOutputSchema = Schema.Struct({
  delivered: Schema.Boolean,
  target: channel.channelTargetSchema,
  messageId: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
  preview: Schema.Trim.check(Schema.isMinLength(1)),
});
export const sendChannelMessageDef = toolDefinition({
  name: "send_channel_message",
  description: "Send a text message to a configured Discord, Telegram, Feishu, or QQ target through the generic channel delivery layer.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(sendChannelMessageInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(sendChannelMessageOutputSchema)),
});
export type ChannelMessagePayload = typeof channelMessagePayloadSchema.Type;
export type SendChannelMessageInput = typeof sendChannelMessageInputSchema.Type;
export type SendChannelMessageOutput = typeof sendChannelMessageOutputSchema.Type;
