import * as channel from "./channel-target";
import * as k from "./schema-kit";
export const channelMessagePayloadSchema = k.struct({
  type: k.literal("text"),
  text: k.t(20_000),
});
export const sendChannelMessageInputSchema = k.struct({
  platform: k.opt(channel.channelPlatformSchema),
  targetAlias: k.opt(k.t(120)),
  targetId: k.opt(k.t(300)),
  message: channelMessagePayloadSchema,
});
export const sendChannelMessageOutputSchema = k.struct({
  delivered: k.bool,
  target: channel.channelTargetSchema,
  messageId: k.nul(k.t()),
  preview: k.t(),
});
export const sendChannelMessageDef = k.tool({
  name: "send_channel_message",
  description: "Send a text message to a configured Discord, Telegram, Feishu, or QQ target through the generic channel delivery layer.",
  inputSchema: sendChannelMessageInputSchema,
  outputSchema: sendChannelMessageOutputSchema,
});
export type ChannelMessagePayload = k.Infer<typeof channelMessagePayloadSchema>;
export type SendChannelMessageInput = k.Infer<typeof sendChannelMessageInputSchema>;
export type SendChannelMessageOutput = k.Infer<typeof sendChannelMessageOutputSchema>;
