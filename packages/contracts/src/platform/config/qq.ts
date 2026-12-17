import { qqTargetTypeSchema } from "../../execution-layer/send-qq-message";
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

const qqConfigSourceSchema = standardSchema(literals(["database", "env", "default"]));

const qqTargetAliasSchema = trimmedString({ min: 1, max: 80 }).check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/, {
    message: "Alias must start with a letter or number and only contain letters, numbers, underscores, or hyphens.",
  })
);

const qqTargetConfigInputSchema = standardSchema(
  Schema.Struct({
    alias: qqTargetAliasSchema,
    label: defaulted(trimmedString({ max: 120 }), ""),
    targetType: qqTargetTypeSchema,
    targetId: trimmedString({ min: 1, max: 200 }),
    enabled: defaulted(Schema.Boolean, true),
  })
);

const qqConfigInputFields = {
  enabled: defaulted(Schema.Boolean, false),
  appId: defaulted(trimmedString({ max: 200 }), ""),
  appSecret: defaulted(trimmedString({ max: 400 }), ""),
  baseUrl: defaulted(trimmedString({ max: 500 }), ""),
  targets: defaulted(array(qqTargetConfigInputSchema, { max: 100 }), []),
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

const qqConfigInputSchema = standardSchema(Schema.Struct(qqConfigInputFields).check(qqConfigCheck));

const qqConfigSchema = standardSchema(
  Schema.Struct({
    ...qqConfigInputFields,
    id: idSchema,
    profileId: idSchema,
    source: qqConfigSourceSchema,
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
  }).check(qqConfigCheck)
);

export { qqConfigInputSchema, qqConfigSchema, qqConfigSourceSchema, qqTargetConfigInputSchema };

export type QqConfig = Infer<typeof qqConfigSchema>;
export type QqConfigInput = Infer<typeof qqConfigInputSchema>;
export type QqConfigSource = Infer<typeof qqConfigSourceSchema>;
export type QqTargetConfigInput = Infer<typeof qqTargetConfigInputSchema>;
