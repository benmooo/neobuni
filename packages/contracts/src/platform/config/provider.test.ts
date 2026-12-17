import { describe, expect, test } from "@effect/vitest";
import { Result, Schema } from "effect";

import {
  OPENCODE_CONSOLE_BASE_URL,
  OPENCODE_DEFAULT_BASE_URL,
  providerConfigInputSchema,
  providerModelListInputSchema,
  webSearchProviderConfigInputSchema,
} from "./provider";

const baseInput = {
  provider: "opencode",
  protocol: "openai",
  model: "glm-5.3-flash",
  apiKey: "sk-test",
  baseUrl: "",
  enabled: true,
};

describe("provider config contracts", () => {
  test("accepts opencode on the OpenAI protocol", () => {
    const parsed = Schema.decodeUnknownSync(providerConfigInputSchema)(baseInput);

    expect(parsed.provider).toBe("opencode");
    expect(parsed.protocol).toBe("openai");
  });

  test("leaves the protocol to the persistence layer when omitted", () => {
    const parsed = Schema.decodeUnknownSync(providerConfigInputSchema)({
      ...baseInput,
      protocol: undefined,
    });

    expect(parsed.protocol).toBeUndefined();
  });

  test("rejects opencode on the Anthropic protocol", () => {
    const result = Schema.decodeUnknownResult(providerConfigInputSchema)({
      ...baseInput,
      protocol: "anthropic",
    });

    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.message).toContain("OpenCode vendor must use the OpenAI protocol.");
    }
  });

  test("requires an API key for opencode", () => {
    const result = Schema.decodeUnknownResult(providerConfigInputSchema)({
      ...baseInput,
      apiKey: "",
    });

    expect(Result.isFailure(result)).toBe(true);
  });

  test("pins the OpenCode Go base URL and keeps Console distinct", () => {
    expect(OPENCODE_DEFAULT_BASE_URL).toBe("https://opencode.ai/inference/go/openai/v1");
    expect(OPENCODE_CONSOLE_BASE_URL).toBe("https://opencode.ai/inference/openai/v1");
  });

  test("can be converted to standard schema at external boundaries", () => {
    const standard = Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(providerConfigInputSchema));
    expect(standard["~standard"].vendor).toBe("effect");
    expect(typeof standard["~standard"].validate).toBe("function");
    expect(typeof standard["~standard"].jsonSchema.input).toBe("function");
  });
});

describe("web search provider contracts", () => {
  test("defaults to DeepSeek with an empty base URL", () => {
    const parsed = Schema.decodeUnknownSync(webSearchProviderConfigInputSchema)({
      apiKey: "sk-search",
    });

    expect(parsed.provider).toBe("deepseek");
    expect(parsed.baseUrl).toBe("");
    expect(parsed.enabled).toBe(true);
  });

  test("requires a search key of its own", () => {
    const result = Schema.decodeUnknownResult(webSearchProviderConfigInputSchema)({
      apiKey: "",
    });

    expect(Result.isFailure(result)).toBe(true);
  });

  test("rejects a malformed base URL", () => {
    const result = Schema.decodeUnknownResult(webSearchProviderConfigInputSchema)({
      apiKey: "sk-search",
      baseUrl: "not a url",
    });

    expect(Result.isFailure(result)).toBe(true);
  });
});

describe("provider model list contracts", () => {
  test("defaults the base URL to empty so the server can fall back", () => {
    const parsed = Schema.decodeUnknownSync(providerModelListInputSchema)({
      provider: "opencode",
    });

    expect(parsed.baseUrl).toBe("");
  });
});
