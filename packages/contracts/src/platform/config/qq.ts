import { Effect, Schema } from "effect";
import { qqTargetTypeSchema } from "../../execution-layer/send-qq-message";

import { idSchema, isoDateTimeSchema } from "../common/base";

const isValidUrl = (value: string) => {
  try {
    const parsed = new URL(value);
    return parsed.href.length > 0;
  } catch {
    return false;
  }
};

const qqConfigSourceSchema = Schema.Literals(["database", "env", "default"]);

const qqTargetAliasSchema = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(80)).check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/, {
    message: "Alias must start with a letter or number and only contain letters, numbers, underscores, or hyphens.",
  })
);

const qqTargetConfigInputSchema = Schema.Struct({
  alias: qqTargetAliasSchema,
  label: Schema.Trim.check(Schema.isMaxLength(120)).pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  targetType: qqTargetTypeSchema,
  targetId: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  enabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
});

const qqConfigInputFields = {
  enabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  appId: Schema.Trim.check(Schema.isMaxLength(200)).pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  appSecret: Schema.Trim.check(Schema.isMaxLength(400)).pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  baseUrl: Schema.Trim.check(Schema.isMaxLength(500)).pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  targets: Schema.Array(qqTargetConfigInputSchema)
    .check(Schema.isMaxLength(100))
    .pipe(Schema.withDecodingDefault(Effect.succeed([]))),
} satisfies Schema.Struct.Fields;

const qqConfigCheck = Schema.makeFilter((value: { readonly baseUrl: string; readonly targets: readonly { readonly alias: string }[] }) => {
  const issues: Schema.FilterIssue[] = [];

  if (value.baseUrl.length > 0 && !isValidUrl(value.baseUrl)) {
    issues.push({
      path: ["baseUrl"],
      issue: "Base URL must be a valid URL.",
    });
  }

  const seenAliases = new Set<string>();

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

const qqConfigInputSchema = Schema.Struct(qqConfigInputFields).check(qqConfigCheck);

const qqConfigSchema = Schema.Struct({
  ...qqConfigInputFields,
  id: idSchema,
  profileId: idSchema,
  source: qqConfigSourceSchema,
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
}).check(qqConfigCheck);

export { qqConfigInputSchema, qqConfigSchema, qqConfigSourceSchema, qqTargetConfigInputSchema };

export type QqConfig = typeof qqConfigSchema.Type;
export type QqConfigInput = typeof qqConfigInputSchema.Type;
export type QqConfigSource = typeof qqConfigSourceSchema.Type;
export type QqTargetConfigInput = typeof qqTargetConfigInputSchema.Type;
