import { Effect, Schema } from "effect";
import { feishuReceiveIdTypeSchema } from "../../execution-layer/send-feishu-message";

import { idSchema, isoDateTimeSchema } from "../common/base";

const isValidUrl = (value: string) => {
  try {
    const parsed = new URL(value);
    return parsed.href.length > 0;
  } catch {
    return false;
  }
};

const feishuConfigSourceSchema = Schema.Literals(["database", "env", "default"]);

const feishuTargetAliasSchema = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(80)).check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/, {
    message: "Alias must start with a letter or number and only contain letters, numbers, underscores, or hyphens.",
  })
);

const feishuTargetConfigInputSchema = Schema.Struct({
  alias: feishuTargetAliasSchema,
  label: Schema.Trim.check(Schema.isMaxLength(120)).pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  receiveIdType: feishuReceiveIdTypeSchema,
  receiveId: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  enabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
});

const feishuConfigInputFields = {
  enabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  appId: Schema.Trim.check(Schema.isMaxLength(200)).pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  appSecret: Schema.Trim.check(Schema.isMaxLength(400)).pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  baseUrl: Schema.Trim.check(Schema.isMaxLength(500)).pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  targets: Schema.Array(feishuTargetConfigInputSchema)
    .check(Schema.isMaxLength(100))
    .pipe(Schema.withDecodingDefault(Effect.succeed([]))),
} satisfies Schema.Struct.Fields;

const feishuConfigCheck = Schema.makeFilter((value: { readonly baseUrl: string; readonly targets: readonly { readonly alias: string }[] }) => {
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

const feishuConfigInputSchema = Schema.Struct(feishuConfigInputFields).check(feishuConfigCheck);

const feishuConfigSchema = Schema.Struct({
  ...feishuConfigInputFields,
  id: idSchema,
  profileId: idSchema,
  source: feishuConfigSourceSchema,
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
}).check(feishuConfigCheck);

export { feishuConfigInputSchema, feishuConfigSchema, feishuConfigSourceSchema, feishuTargetConfigInputSchema };

export type FeishuConfig = typeof feishuConfigSchema.Type;
export type FeishuConfigInput = typeof feishuConfigInputSchema.Type;
export type FeishuConfigSource = typeof feishuConfigSourceSchema.Type;
export type FeishuTargetConfigInput = typeof feishuTargetConfigInputSchema.Type;
