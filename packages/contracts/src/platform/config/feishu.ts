import { feishuReceiveIdTypeSchema } from "../../execution-layer/send-feishu-message";
import { array, defaulted, type Infer, literals, Schema, standardSchema, trimmedString } from "../../schema";
import { idSchema, isoDateTimeSchema } from "../common/base";

const isValidUrl = (value: string) => {
  try {
    const parsed = new URL(value);
    return parsed.href.length > 0;
  } catch {
    return false;
  }
};

const feishuConfigSourceSchema = standardSchema(literals(["database", "env", "default"]));

const feishuTargetAliasSchema = trimmedString({ min: 1, max: 80 }).check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/, {
    message: "Alias must start with a letter or number and only contain letters, numbers, underscores, or hyphens.",
  })
);

const feishuTargetConfigInputSchema = standardSchema(
  Schema.Struct({
    alias: feishuTargetAliasSchema,
    label: defaulted(trimmedString({ max: 120 }), ""),
    receiveIdType: feishuReceiveIdTypeSchema,
    receiveId: trimmedString({ min: 1, max: 200 }),
    enabled: defaulted(Schema.Boolean, true),
  })
);

const feishuConfigInputFields = {
  enabled: defaulted(Schema.Boolean, false),
  appId: defaulted(trimmedString({ max: 200 }), ""),
  appSecret: defaulted(trimmedString({ max: 400 }), ""),
  baseUrl: defaulted(trimmedString({ max: 500 }), ""),
  targets: defaulted(array(feishuTargetConfigInputSchema, { max: 100 }), []),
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

const feishuConfigInputSchema = standardSchema(Schema.Struct(feishuConfigInputFields).check(feishuConfigCheck));

const feishuConfigSchema = standardSchema(
  Schema.Struct({
    ...feishuConfigInputFields,
    id: idSchema,
    profileId: idSchema,
    source: feishuConfigSourceSchema,
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
  }).check(feishuConfigCheck)
);

export { feishuConfigInputSchema, feishuConfigSchema, feishuConfigSourceSchema, feishuTargetConfigInputSchema };

export type FeishuConfig = Infer<typeof feishuConfigSchema>;
export type FeishuConfigInput = Infer<typeof feishuConfigInputSchema>;
export type FeishuConfigSource = Infer<typeof feishuConfigSourceSchema>;
export type FeishuTargetConfigInput = Infer<typeof feishuTargetConfigInputSchema>;
