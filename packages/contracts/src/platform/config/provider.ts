import { array, defaulted, type Infer, literal, literals, optional, record, Schema, standardSchema, trimmedString } from "../../schema";

import { isoDateTimeSchema } from "../common/base";

const isValidUrl = (value: string) => {
  try {
    const parsed = new URL(value);
    return parsed.href.length > 0;
  } catch {
    return false;
  }
};

const providerVendorSchema = standardSchema(literals(["mock", "openai", "openrouter", "anthropic", "deepseek", "qwen", "opencode"]));

const providerProtocolSchema = standardSchema(literals(["mock", "openai", "anthropic"]));

const OPENCODE_DEFAULT_BASE_URL = "https://opencode.ai/inference/go/openai/v1";
const OPENCODE_CONSOLE_BASE_URL = "https://opencode.ai/inference/openai/v1";

const providerConfigInputFields = {
  provider: providerVendorSchema,
  protocol: optional(providerProtocolSchema),
  model: trimmedString({ min: 1, max: 120 }),
  apiKey: defaulted(trimmedString({ max: 400 }), ""),
  baseUrl: defaulted(trimmedString({ max: 500 }), ""),
  enabled: defaulted(Schema.Boolean, true),
  metadata: defaulted(record(Schema.Unknown), {}),
} satisfies Schema.Struct.Fields;

const checkProviderConfig = (value: Schema.Struct.Type<typeof providerConfigInputFields>): Schema.FilterOutput => {
  const issues: Schema.FilterIssue[] = [];
  const protocol = value.protocol;

  if (value.provider === "mock" && protocol !== undefined && protocol !== "mock") {
    issues.push({
      path: ["protocol"],
      issue: "Mock provider must use the mock protocol.",
    });
  }

  if (protocol === "mock" && value.provider !== "mock") {
    issues.push({
      path: ["provider"],
      issue: "Only the mock provider can use the mock protocol.",
    });
  }

  const effectiveProtocol = protocol ?? (value.provider === "mock" ? "mock" : "openai");
  if (effectiveProtocol !== "mock" && value.apiKey.length === 0) {
    issues.push({
      path: ["apiKey"],
      issue: "This provider requires an API key.",
    });
  }

  if ((value.provider === "deepseek" || value.provider === "qwen") && value.baseUrl.length === 0) {
    issues.push({
      path: ["baseUrl"],
      issue: "This provider requires a Base URL.",
    });
  }

  if (value.baseUrl.length > 0 && !isValidUrl(value.baseUrl)) {
    issues.push({
      path: ["baseUrl"],
      issue: "Base URL must be a valid URL.",
    });
  }

  if (protocol !== undefined) {
    if (value.provider === "openai" && protocol !== "openai") {
      issues.push({
        path: ["protocol"],
        issue: "OpenAI vendor must use the OpenAI protocol.",
      });
    }

    if (value.provider === "openrouter" && protocol !== "openai") {
      issues.push({
        path: ["protocol"],
        issue: "OpenRouter vendor must use the OpenAI protocol.",
      });
    }

    if (value.provider === "anthropic" && protocol !== "anthropic") {
      issues.push({
        path: ["protocol"],
        issue: "Anthropic vendor must use the Anthropic protocol.",
      });
    }

    if (value.provider === "qwen" && protocol !== "openai") {
      issues.push({
        path: ["protocol"],
        issue: "Qwen vendor currently supports only the OpenAI protocol.",
      });
    }

    if (value.provider === "opencode" && protocol !== "openai") {
      issues.push({
        path: ["protocol"],
        issue: "OpenCode vendor must use the OpenAI protocol.",
      });
    }
  }

  return issues.length > 0 ? issues : undefined;
};

const providerConfigInputSchema = standardSchema(Schema.Struct(providerConfigInputFields).check(Schema.makeFilter(checkProviderConfig)));

const webSearchProviderConfigInputSchema = standardSchema(
  Schema.Struct({
    provider: defaulted(literal("deepseek"), "deepseek"),
    apiKey: trimmedString({ min: 1, max: 400 }),
    baseUrl: defaulted(trimmedString({ max: 500 }), ""),
    enabled: defaulted(Schema.Boolean, true),
  }).check(
    Schema.makeFilter((value: { readonly baseUrl: string }) =>
      value.baseUrl.length === 0 || isValidUrl(value.baseUrl)
        ? undefined
        : {
            path: ["baseUrl"],
            issue: "Base URL must be a valid URL.",
          }
    )
  )
);

const providerModelListInputSchema = standardSchema(
  Schema.Struct({
    provider: providerVendorSchema,
    baseUrl: defaulted(trimmedString({ max: 500 }), ""),
  })
);

const providerModelListSchema = standardSchema(
  Schema.Struct({
    models: array(trimmedString({ min: 1 })),
  })
);

const providerConfigSchema = standardSchema(
  Schema.Struct({
    ...providerConfigInputFields,
    id: Schema.String,
    profileId: Schema.String,
    protocol: providerProtocolSchema,
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
  }).check(Schema.makeFilter(checkProviderConfig))
);

export {
  OPENCODE_CONSOLE_BASE_URL,
  OPENCODE_DEFAULT_BASE_URL,
  providerConfigInputSchema,
  providerConfigSchema,
  providerModelListInputSchema,
  providerModelListSchema,
  providerProtocolSchema,
  providerVendorSchema,
  webSearchProviderConfigInputSchema,
};

export type ProviderConfig = Infer<typeof providerConfigSchema>;
export type ProviderModelList = Infer<typeof providerModelListSchema>;
export type ProviderModelListInput = Infer<typeof providerModelListInputSchema>;
export type ProviderConfigInput = Infer<typeof providerConfigInputSchema>;
export type ProviderProtocol = Infer<typeof providerProtocolSchema>;
export type ProviderVendor = Infer<typeof providerVendorSchema>;
export type WebSearchProviderConfigInput = Infer<typeof webSearchProviderConfigInputSchema>;
