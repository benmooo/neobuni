import { Effect, Schema } from "effect";

import { isoDateTimeSchema } from "../common/base";

const isValidUrl = (value: string) => {
  try {
    const parsed = new URL(value);
    return parsed.href.length > 0;
  } catch {
    return false;
  }
};

const providerVendorSchema = Schema.Literals(["mock", "openai", "openrouter", "anthropic", "deepseek", "qwen", "opencode"]);

const providerProtocolSchema = Schema.Literals(["mock", "openai", "anthropic"]);

const OPENCODE_DEFAULT_BASE_URL = "https://opencode.ai/inference/go/openai/v1";
const OPENCODE_CONSOLE_BASE_URL = "https://opencode.ai/inference/openai/v1";

const providerConfigInputFields = {
  provider: providerVendorSchema,
  protocol: Schema.optional(providerProtocolSchema),
  model: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  apiKey: Schema.Trim.check(Schema.isMaxLength(400)).pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  baseUrl: Schema.Trim.check(Schema.isMaxLength(500)).pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  enabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  metadata: Schema.Record(Schema.String, Schema.Unknown).pipe(Schema.withDecodingDefault(Effect.succeed({}))),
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

const providerConfigInputSchema = Schema.Struct(providerConfigInputFields).check(Schema.makeFilter(checkProviderConfig));

const webSearchProviderConfigInputSchema = Schema.Struct({
  provider: Schema.Literal("deepseek").pipe(Schema.withDecodingDefault(Effect.succeed("deepseek"))),
  apiKey: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(400)),
  baseUrl: Schema.Trim.check(Schema.isMaxLength(500)).pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  enabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
}).check(
  Schema.makeFilter((value: { readonly baseUrl: string }) =>
    value.baseUrl.length === 0 || isValidUrl(value.baseUrl)
      ? undefined
      : {
          path: ["baseUrl"],
          issue: "Base URL must be a valid URL.",
        }
  )
);

const providerModelListInputSchema = Schema.Struct({
  provider: providerVendorSchema,
  baseUrl: Schema.Trim.check(Schema.isMaxLength(500)).pipe(Schema.withDecodingDefault(Effect.succeed(""))),
});

const providerModelListSchema = Schema.Struct({
  models: Schema.Array(Schema.Trim.check(Schema.isMinLength(1))),
});

const providerConfigSchema = Schema.Struct({
  ...providerConfigInputFields,
  id: Schema.String,
  profileId: Schema.String,
  protocol: providerProtocolSchema,
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
}).check(Schema.makeFilter(checkProviderConfig));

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

export type ProviderConfig = typeof providerConfigSchema.Type;
export type ProviderModelList = typeof providerModelListSchema.Type;
export type ProviderModelListInput = typeof providerModelListInputSchema.Type;
export type ProviderConfigInput = typeof providerConfigInputSchema.Type;
export type ProviderProtocol = typeof providerProtocolSchema.Type;
export type ProviderVendor = typeof providerVendorSchema.Type;
export type WebSearchProviderConfigInput = typeof webSearchProviderConfigInputSchema.Type;
