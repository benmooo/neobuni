import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";
import * as channel from "./channel-target";

export const listChannelTargetsInputSchema = Schema.Struct({
  platform: Schema.optional(channel.channelPlatformSchema),
});
export const listChannelTargetsOutputSchema = Schema.Struct({
  count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  items: Schema.Array(
    Schema.Struct({
      ...channel.channelTargetSchema.fields,
      label: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
    })
  ),
});
export const listChannelTargetsDef = toolDefinition({
  name: "list_channel_targets",
  description: "List configured generic channel delivery targets across Discord, Telegram, Feishu, and QQ.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(listChannelTargetsInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(listChannelTargetsOutputSchema)),
});
export type ListChannelTargetsInput = typeof listChannelTargetsInputSchema.Type;
export type ListChannelTargetsOutput = typeof listChannelTargetsOutputSchema.Type;
