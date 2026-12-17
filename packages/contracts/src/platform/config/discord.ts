import { array, defaulted, type Infer, literals, record, Schema, standardSchema, trimmedString } from "../../schema";

import { idSchema, isoDateTimeSchema } from "../common/base";

const messagingConfigSourceSchema = standardSchema(literals(["database", "env", "default"]));

const messagingPlatformSchema = standardSchema(literals(["discord", "telegram", "feishu", "qq"]));

const messagingTargetTypeSchema = standardSchema(literals(["channel", "group", "supergroup", "topic"]));

const targetAliasSchema = trimmedString({ min: 1, max: 80 }).check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/, {
    message: "Alias must start with a letter or number and only contain letters, numbers, underscores, or hyphens.",
  })
);

const discordMessagingTargetInputSchema = standardSchema(
  Schema.Struct({
    alias: targetAliasSchema,
    label: defaulted(trimmedString({ max: 120 }), ""),
    targetType: messagingTargetTypeSchema,
    targetId: trimmedString({ min: 1, max: 200 }),
    enabled: defaulted(Schema.Boolean, true),
    metadata: defaulted(record(Schema.Unknown), {}),
  })
);

const discordMessagingConfigInputFields = {
  enabled: defaulted(Schema.Boolean, false),
  botToken: defaulted(trimmedString({ max: 400 }), ""),
  appId: defaulted(trimmedString({ max: 200 }), ""),
  publicKey: defaulted(trimmedString({ max: 300 }), ""),
  webhookSecret: defaulted(trimmedString({ max: 300 }), ""),
  metadata: defaulted(record(Schema.Unknown), {}),
  targets: defaulted(array(discordMessagingTargetInputSchema, { max: 100 }), []),
} satisfies Schema.Struct.Fields;

const uniqueTargetAliasesCheck = Schema.makeFilter((value: { readonly targets: readonly { readonly alias: string }[] }) => {
  const seenAliases = new Set<string>();
  const issues: Schema.FilterIssue[] = [];

  value.targets.forEach((target, index) => {
    if (!seenAliases.has(target.alias)) {
      seenAliases.add(target.alias);
      return;
    }

    issues.push({
      path: ["targets", index, "alias"],
      issue: "Target aliases must be unique.",
    });
  });

  return issues.length > 0 ? issues : undefined;
});

const discordMessagingConfigInputSchema = standardSchema(Schema.Struct(discordMessagingConfigInputFields).check(uniqueTargetAliasesCheck));

const discordMessagingConfigSchema = standardSchema(
  Schema.Struct({
    ...discordMessagingConfigInputFields,
    id: idSchema,
    profileId: idSchema,
    source: messagingConfigSourceSchema,
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
  }).check(uniqueTargetAliasesCheck)
);

export {
  discordMessagingConfigInputSchema,
  discordMessagingConfigSchema,
  discordMessagingTargetInputSchema,
  messagingConfigSourceSchema,
  messagingPlatformSchema,
  messagingTargetTypeSchema,
};

export type DiscordMessagingConfig = Infer<typeof discordMessagingConfigSchema>;
export type DiscordMessagingConfigInput = Infer<typeof discordMessagingConfigInputSchema>;
export type DiscordMessagingTargetInput = Infer<typeof discordMessagingTargetInputSchema>;
export type MessagingConfigSource = Infer<typeof messagingConfigSourceSchema>;
export type MessagingPlatform = Infer<typeof messagingPlatformSchema>;
export type MessagingTargetType = Infer<typeof messagingTargetTypeSchema>;
