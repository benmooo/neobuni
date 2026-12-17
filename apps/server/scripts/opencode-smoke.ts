import { OPENCODE_DEFAULT_BASE_URL } from "@neobuni/contracts";
import { Effect, Layer, ManagedRuntime, Schema } from "effect";

import { HttpClient } from "../src/effect/http";
import { buildOpenCodeHeaders } from "../src/providers/opencode";
import { ProviderService } from "../src/providers/ProviderService";

const apiKey = process.env.OPENCODE_API_KEY?.trim() ?? "";
const model = process.env.OPENCODE_MODEL?.trim() || "glm-5.3-flash";

if (apiKey.length === 0) {
  throw new Error("OPENCODE_API_KEY is required (OpenCode Go or Console key).");
}

class OpenCodeSmokeError extends Schema.TaggedError<OpenCodeSmokeError>()("OpenCodeSmokeError", {
  operation: Schema.String,
  message: Schema.String,
}) {}

const main = Effect.gen(function* () {
  const provider = yield* ProviderService;
  const headers = buildOpenCodeHeaders({ sessionId: "smoke:opencode" });

  const models = yield* provider.listOpenCodeModels({});
  console.log(`catalogue: ${models.length} models`);
  if (!models.includes(model)) {
    console.warn(`warning: "${model}" is not in the catalogue; check the id before saving it in Settings.`);
  }

  const chatStartedAt = Date.now();
  const chatText = yield* provider.createChatCompletion(
    {
      apiKey,
      baseUrl: OPENCODE_DEFAULT_BASE_URL,
      headers,
      model,
    },
    [{ role: "user", content: "Reply with exactly: ok" }],
    { maxTokens: 16, temperature: 0 }
  );
  console.log(`chat: ${Date.now() - chatStartedAt}ms → ${JSON.stringify(chatText.trim())}`);

  const jsonStartedAt = Date.now();
  const jsonText = yield* provider.createChatCompletion(
    {
      apiKey,
      baseUrl: OPENCODE_DEFAULT_BASE_URL,
      headers,
      model,
    },
    [
      {
        role: "system",
        content: 'Return JSON only, no markdown fences: {"ok":true,"note":"pong"}',
      },
      { role: "user", content: "ping" },
    ],
    { maxTokens: 64, temperature: 0 }
  );

  let parsedJson: unknown = null;
  try {
    parsedJson = JSON.parse(jsonText.trim());
  } catch {
    parsedJson = null;
  }

  if (parsedJson === null) {
    return yield* Effect.fail(new OpenCodeSmokeError({ operation: "jsonProbe", message: `model did not return parseable JSON: ${jsonText}` }));
  }

  console.log(`json: ${Date.now() - jsonStartedAt}ms → ${JSON.stringify(parsedJson)}`);
  console.log("opencode provider probe passed");
});

const runtime = ManagedRuntime.make(ProviderService.layer.pipe(Layer.provide(HttpClient.layer)));

try {
  await runtime.runPromise(main);
} finally {
  await runtime.dispose();
}
