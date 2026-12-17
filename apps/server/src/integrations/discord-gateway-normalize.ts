import { Schema } from "effect";

import { trimmedNonEmptyString } from "./internal";

const authorSchema = Schema.Struct({ id: Schema.optional(Schema.String), bot: Schema.optional(Schema.Boolean) });
const referencedMessageSchema = Schema.Struct({ author: Schema.optional(authorSchema) });

const discordGatewayMessageCreateEventSchema = Schema.Struct({
  id: Schema.optional(Schema.String),
  guild_id: Schema.optional(Schema.String),
  channel_id: Schema.optional(Schema.String),
  content: Schema.optional(Schema.String),
  author: Schema.optional(authorSchema),
  mentions: Schema.optional(Schema.Array(Schema.Struct({ id: Schema.optional(Schema.String), bot: Schema.optional(Schema.Boolean) }))),
  referenced_message: Schema.optional(Schema.NullOr(referencedMessageSchema)),
});
const discordGatewayInboundPromptSchema = Schema.Struct({
  eventId: trimmedNonEmptyString,
  scopeKey: trimmedNonEmptyString,
  targetId: trimmedNonEmptyString,
  latestUserText: trimmedNonEmptyString,
});

type DiscordGatewayMessageCreateEvent = (typeof discordGatewayMessageCreateEventSchema)["Type"];
type DiscordGatewayInboundPrompt = (typeof discordGatewayInboundPromptSchema)["Type"];

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const normalizeDiscordGatewayMessage = (input: { applicationId: string; event: DiscordGatewayMessageCreateEvent }): DiscordGatewayInboundPrompt | null => {
  const eventId = input.event.id?.trim() ?? "";
  const guildId = input.event.guild_id?.trim() ?? "";
  const channelId = input.event.channel_id?.trim() ?? "";
  const content = input.event.content?.trim() ?? "";
  if (!(eventId && guildId && channelId && content) || input.event.author?.bot) {
    return null;
  }
  const mentionPattern = new RegExp(`<@!?${escapeRegExp(input.applicationId)}>`, "g");
  const mentioned = (input.event.mentions ?? []).some((mention) => mention.id === input.applicationId) || mentionPattern.test(content);
  const repliedToBot = input.event.referenced_message?.author?.id === input.applicationId && input.event.referenced_message.author.bot === true;
  if (!(mentioned || repliedToBot)) {
    return null;
  }
  const latestUserText = mentioned ? content.replace(mentionPattern, " ").replace(/\s+/g, " ").trim() : content;
  if (latestUserText.length === 0) {
    return null;
  }
  return { eventId, scopeKey: `${guildId}:${channelId}`, targetId: channelId, latestUserText };
};

export type { DiscordGatewayInboundPrompt, DiscordGatewayMessageCreateEvent };
export { discordGatewayInboundPromptSchema, discordGatewayMessageCreateEventSchema, normalizeDiscordGatewayMessage };
