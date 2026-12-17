import { Effect, Schema } from "effect";

import { idSchema, isoDateTimeSchema } from "../common/base";

const messagingConfigSourceSchema = Schema.Literals(["database", "env", "default"]);

const messagingPlatformSchema = Schema.Literals(["discord", "telegram", "feishu", "qq"]);

const messagingTargetTypeSchema = Schema.Literals(["channel", "group", "supergroup", "topic"]);

const targetAliasSchema = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(80)).check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/, {
    message: "Alias must start with a letter or number and only contain letters, numbers, underscores, or hyphens.",
  })
);

const discordMessagingTargetInputSchema = Schema.Struct({
  alias: targetAliasSchema,
  label: Schema.Trim.check(Schema.isMaxLength(120)).pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  targetType: messagingTargetTypeSchema,
  targetId: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  enabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  metadata: Schema.Record(Schema.String, Schema.Unknown).pipe(Schema.withDecodingDefault(Effect.succeed({}))),
});

const discordMessagingConfigInputFields = {
  enabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  botToken: Schema.Trim.check(Schema.isMaxLength(400)).pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  appId: Schema.Trim.check(Schema.isMaxLength(200)).pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  publicKey: Schema.Trim.check(Schema.isMaxLength(300)).pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  webhookSecret: Schema.Trim.check(Schema.isMaxLength(300)).pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  metadata: Schema.Record(Schema.String, Schema.Unknown).pipe(Schema.withDecodingDefault(Effect.succeed({}))),
  targets: Schema.Array(discordMessagingTargetInputSchema)
    .check(Schema.isMaxLength(100))
    .pipe(Schema.withDecodingDefault(Effect.succeed([]))),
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

const discordMessagingConfigInputSchema = Schema.Struct(discordMessagingConfigInputFields).check(uniqueTargetAliasesCheck);

const discordMessagingConfigSchema = Schema.Struct({
  ...discordMessagingConfigInputFields,
  id: idSchema,
  profileId: idSchema,
  source: messagingConfigSourceSchema,
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
}).check(uniqueTargetAliasesCheck);

export {
  discordMessagingConfigInputSchema,
  discordMessagingConfigSchema,
  discordMessagingTargetInputSchema,
  messagingConfigSourceSchema,
  messagingPlatformSchema,
  messagingTargetTypeSchema,
};

export type DiscordMessagingConfig = typeof discordMessagingConfigSchema.Type;
export type DiscordMessagingConfigInput = typeof discordMessagingConfigInputSchema.Type;
export type DiscordMessagingTargetInput = typeof discordMessagingTargetInputSchema.Type;
export type MessagingConfigSource = typeof messagingConfigSourceSchema.Type;
export type MessagingPlatform = typeof messagingPlatformSchema.Type;
export type MessagingTargetType = typeof messagingTargetTypeSchema.Type;
