import { messageKindSchema, messageRoleSchema } from "@neobuni/contracts";
import { Schema } from "effect";

import { isoDateTimeSchema, jsonRecordSchema } from "../schema-codec";

const discordExternalConversationRolloverReasonSchema = Schema.Literals(["message_count", "estimated_tokens", "idle"]);

const discordExternalConversationRolloverLimitsSchema = Schema.Struct({
  maxWindowMessageCount: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  maxWindowEstimatedTokens: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  maxWindowIdleMs: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  seedMessageCount: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});

const discordExternalConversationWindowStatsSchema = Schema.Struct({
  messageCount: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  totalContentChars: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  estimatedTokens: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  lastMessageAt: Schema.NullOr(isoDateTimeSchema),
});

const discordExternalConversationSeedMessageSchema = Schema.Struct({
  id: Schema.Trim.check(Schema.isMinLength(1)),
  role: messageRoleSchema,
  kind: messageKindSchema,
  content: Schema.String,
  metadata: jsonRecordSchema,
  createdAt: isoDateTimeSchema,
});

type DiscordExternalConversationRolloverReason = typeof discordExternalConversationRolloverReasonSchema.Type;
type DiscordExternalConversationRolloverLimits = typeof discordExternalConversationRolloverLimitsSchema.Type;
type DiscordExternalConversationWindowStats = typeof discordExternalConversationWindowStatsSchema.Type;
type DiscordExternalConversationSeedMessage = typeof discordExternalConversationSeedMessageSchema.Type;

const DISCORD_EXTERNAL_CONVERSATION_ROLLOVER_LIMITS: DiscordExternalConversationRolloverLimits = {
  maxWindowMessageCount: 120,
  maxWindowEstimatedTokens: 24_000,
  maxWindowIdleMs: 72 * 60 * 60 * 1000,
  seedMessageCount: 12,
};

const estimateDiscordExternalConversationTokens = (totalContentChars: number) => Math.ceil(totalContentChars / 4);

const decideDiscordExternalConversationRollover = (input: {
  stats: DiscordExternalConversationWindowStats;
  now: string;
  limits?: DiscordExternalConversationRolloverLimits;
}) => {
  const limits = input.limits ?? DISCORD_EXTERNAL_CONVERSATION_ROLLOVER_LIMITS;

  if (input.stats.messageCount >= limits.maxWindowMessageCount) {
    return {
      shouldRollover: true,
      reason: "message_count" as const,
    };
  }

  if (input.stats.estimatedTokens >= limits.maxWindowEstimatedTokens) {
    return {
      shouldRollover: true,
      reason: "estimated_tokens" as const,
    };
  }

  if (input.stats.lastMessageAt !== null && Date.parse(input.now) - Date.parse(input.stats.lastMessageAt) >= limits.maxWindowIdleMs) {
    return {
      shouldRollover: true,
      reason: "idle" as const,
    };
  }

  return {
    shouldRollover: false,
    reason: null,
  };
};

const selectDiscordExternalConversationSeedMessages = (input: { messages: DiscordExternalConversationSeedMessage[]; seedMessageCount: number }) =>
  input.messages.filter((message) => message.role !== "system").slice(-input.seedMessageCount);

export type {
  DiscordExternalConversationRolloverLimits,
  DiscordExternalConversationRolloverReason,
  DiscordExternalConversationSeedMessage,
  DiscordExternalConversationWindowStats,
};
export {
  DISCORD_EXTERNAL_CONVERSATION_ROLLOVER_LIMITS,
  decideDiscordExternalConversationRollover,
  discordExternalConversationRolloverLimitsSchema,
  discordExternalConversationRolloverReasonSchema,
  discordExternalConversationSeedMessageSchema,
  discordExternalConversationWindowStatsSchema,
  estimateDiscordExternalConversationTokens,
  selectDiscordExternalConversationSeedMessages,
};
