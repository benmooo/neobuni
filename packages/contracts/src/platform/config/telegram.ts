import type { Infer } from "../../schema";

import { discordMessagingConfigInputSchema, discordMessagingConfigSchema, discordMessagingTargetInputSchema } from "./discord";

const telegramMessagingTargetInputSchema = discordMessagingTargetInputSchema;
const telegramMessagingConfigInputSchema = discordMessagingConfigInputSchema;
const telegramMessagingConfigSchema = discordMessagingConfigSchema;

export { telegramMessagingConfigInputSchema, telegramMessagingConfigSchema, telegramMessagingTargetInputSchema };

export type TelegramMessagingConfig = Infer<typeof telegramMessagingConfigSchema>;
export type TelegramMessagingConfigInput = Infer<typeof telegramMessagingConfigInputSchema>;
export type TelegramMessagingTargetInput = Infer<typeof telegramMessagingTargetInputSchema>;
