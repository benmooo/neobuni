import { discordMessagingConfigInputSchema, discordMessagingConfigSchema, discordMessagingTargetInputSchema } from "./discord";

const telegramMessagingTargetInputSchema = discordMessagingTargetInputSchema;
const telegramMessagingConfigInputSchema = discordMessagingConfigInputSchema;
const telegramMessagingConfigSchema = discordMessagingConfigSchema;

export { telegramMessagingConfigInputSchema, telegramMessagingConfigSchema, telegramMessagingTargetInputSchema };

export type TelegramMessagingConfig = typeof telegramMessagingConfigSchema.Type;
export type TelegramMessagingConfigInput = typeof telegramMessagingConfigInputSchema.Type;
export type TelegramMessagingTargetInput = typeof telegramMessagingTargetInputSchema.Type;
