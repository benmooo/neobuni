import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";

import { ProviderService } from "./ProviderService";

const base = {
  model: "test-model",
  apiKey: "test-key",
  baseUrl: "https://example.com/v1",
  enabled: true,
} as const;
const layer = ProviderService.layerTest({});
const cases = [
  [{ ...base, provider: "openai", protocol: "openai" }, undefined, "openai"],
  [
    {
      ...base,
      provider: "openrouter",
      protocol: "openai",
      baseUrl: "https://openrouter.ai/api/v1",
    },
    undefined,
    "openrouter",
  ],
  [{ ...base, provider: "deepseek", protocol: "anthropic" }, undefined, "anthropic"],
  [{ ...base, provider: "qwen", protocol: "openai" }, undefined, "openai"],
  [
    {
      ...base,
      provider: "opencode",
      protocol: "openai",
      model: "glm-5.3-flash",
      baseUrl: "",
    },
    { sessionId: "thread-1" },
    "openai-chat",
  ],
  [{ ...base, provider: "qwen", protocol: "anthropic", enabled: false }, undefined, "buni-mock"],
] as const;

describe("createTextAdapter", () => {
  it.effect("selects the expected adapter for each provider config", () =>
    Effect.gen(function* () {
      const service = yield* ProviderService;
      for (const [config, options, expected] of cases) {
        expect((yield* service.createTextAdapter(config, options)).name).toBe(expected);
      }
    }).pipe(Effect.provide(layer))
  );

  it.effect("rejects invalid vendor protocol combinations and empty keys", () =>
    Effect.gen(function* () {
      const service = yield* ProviderService;
      const failures = [
        [{ ...base, provider: "qwen", protocol: "anthropic" }, "Qwen vendor currently supports only the OpenAI protocol."],
        [{ ...base, provider: "openrouter", protocol: "anthropic" }, "OpenRouter vendor must use the OpenAI protocol."],
        [{ ...base, provider: "opencode", protocol: "anthropic" }, "OpenCode vendor must use the OpenAI protocol."],
        [{ ...base, provider: "openai", protocol: "openai", apiKey: "" }, "openai provider is selected, but apiKey is empty."],
      ] as const;
      for (const [config, message] of failures) {
        const error = yield* service.createTextAdapter(config).pipe(Effect.flip);
        expect(error).toMatchObject({ _tag: "ValidationError", message });
      }
    }).pipe(Effect.provide(layer))
  );
});
