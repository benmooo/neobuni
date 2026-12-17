import * as channel from "./channel-target";
import * as k from "./schema-kit";
export const listChannelTargetsInputSchema = k.struct({
  platform: k.opt(channel.channelPlatformSchema),
});
export const listChannelTargetsOutputSchema = k.struct({
  count: k.int(0),
  items: k.list(
    k.struct({
      ...channel.channelTargetSchema.fields,
      label: k.nul(k.t()),
    })
  ),
});
export const listChannelTargetsDef = k.tool({
  name: "list_channel_targets",
  description: "List configured generic channel delivery targets across Discord, Telegram, Feishu, and QQ.",
  inputSchema: listChannelTargetsInputSchema,
  outputSchema: listChannelTargetsOutputSchema,
});
export type ListChannelTargetsInput = k.Infer<typeof listChannelTargetsInputSchema>;
export type ListChannelTargetsOutput = k.Infer<typeof listChannelTargetsOutputSchema>;
