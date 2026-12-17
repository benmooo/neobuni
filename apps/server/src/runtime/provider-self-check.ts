import { ProviderError, type RuntimeProviderCheck, type RuntimeProviderCheckSlot, runtimeProviderChecksSchema } from "@neobuni/contracts";
import { chat } from "@tanstack/ai";
import { Effect, Schema, Stream } from "effect";

import { type ProviderConfig as ProviderConfigRecord, ProviderService, type ProviderServiceError } from "../providers/ProviderService";

type ProviderConfig = ProviderConfigRecord | null;
type ConfiguredProvider = ProviderConfigRecord;

const trimPreview = (value: string) => (value.length > 80 ? `${value.slice(0, 80)}...` : value);

const checkResult = (
  slot: RuntimeProviderCheckSlot,
  config: ProviderConfig,
  startedAt: number | null,
  status: RuntimeProviderCheck["status"],
  message: string,
  detail: Record<string, unknown> | null
): RuntimeProviderCheck => ({
  slot,
  status,
  provider: config?.provider ?? null,
  model: config?.model ?? null,
  checkedAt: new Date().toISOString(),
  durationMs: startedAt === null ? null : Math.max(0, Date.now() - startedAt),
  message,
  detail,
});

const skipped = (slot: RuntimeProviderCheckSlot, config: ProviderConfig, message: string) => checkResult(slot, config, null, "skip", message, null);

const probe = (
  slot: RuntimeProviderCheckSlot,
  config: ConfiguredProvider,
  run: Effect.Effect<{ message: string; detail: Record<string, unknown> }, ProviderServiceError, ProviderService>
) =>
  Effect.gen(function* () {
    const startedAt = Date.now();
    const onError = (error: { readonly message: string }) =>
      Effect.succeed(checkResult(slot, config, startedAt, "fail", error.message || "Provider probe failed", null));
    return yield* run.pipe(
      Effect.map((result) => checkResult(slot, config, startedAt, "pass", result.message, result.detail)),
      Effect.catchTags({
        ProviderError: onError,
        ProviderRateLimitError: onError,
        ProviderTimeoutError: onError,
        ValidationError: onError,
      })
    );
  });

const collectChatText = Effect.fnUntraced(function* (config: ConfiguredProvider) {
  const providers = yield* ProviderService;
  const adapter = yield* providers.createTextAdapter(config, {
    sessionId: `provider-self-check:${crypto.randomUUID()}`,
  });
  let text = "";
  yield* Stream.fromAsyncIterable(
    chat({
      adapter,
      threadId: `provider-self-check:${crypto.randomUUID()}`,
      messages: [{ role: "user", content: "Reply with ok." }],
    }),
    (cause) =>
      new ProviderError({
        provider: config.provider,
        operation: "providerSelfCheck",
        message: cause instanceof Error ? cause.message : "Provider probe failed",
        retryable: false,
        cause,
      })
  ).pipe(
    Stream.runForEach((chunk) => {
      if (chunk.type === "TEXT_MESSAGE_CONTENT" && chunk.delta) {
        text += chunk.delta;
      }
      if (chunk.type === "RUN_ERROR") {
        return Effect.fail(
          new ProviderError({ provider: config.provider, operation: "providerSelfCheck", message: chunk.message || "Provider probe failed", retryable: false })
        );
      }
      return Effect.void;
    })
  );
  return text.trim();
});

const probeChat = (slot: RuntimeProviderCheckSlot, config: ConfiguredProvider) =>
  probe(
    slot,
    config,
    collectChatText(config).pipe(
      Effect.map((rawPreview) => {
        const preview = trimPreview(rawPreview);
        return {
          message: preview.length > 0 ? `Probe ok: ${preview}` : "Probe ok",
          detail: preview.length > 0 ? { preview, protocol: config.protocol } : { protocol: config.protocol },
        };
      })
    )
  );

const probeEmbedding = (slot: RuntimeProviderCheckSlot, config: ConfiguredProvider) =>
  config.protocol === "openai"
    ? Effect.gen(function* () {
        const providers = yield* ProviderService;
        return yield* probe(
          slot,
          config,
          providers
            .createEmbedding(
              {
                apiKey: config.apiKey,
                model: config.model,
                baseUrl: config.baseUrl || undefined,
              },
              "provider health check"
            )
            .pipe(
              Effect.map((embedding) => ({
                message: `Probe ok: embedding length ${embedding.length}`,
                detail: {
                  protocol: config.protocol,
                  embeddingLength: embedding.length,
                },
              }))
            )
        );
      })
    : Effect.succeed(skipped(slot, config, "Embedding probe currently supports only OpenAI-compatible transports"));

const runProviderCheck = (slot: RuntimeProviderCheckSlot, config: ProviderConfig) => {
  if (!config) {
    return Effect.succeed(skipped(slot, config, "Provider not configured"));
  }
  if (!config.enabled) {
    return Effect.succeed(skipped(slot, config, "Provider disabled"));
  }
  if (config.provider === "mock" || config.protocol === "mock") {
    return Effect.succeed(skipped(slot, config, "Mock provider uses no external probe"));
  }
  if (config.apiKey.trim().length === 0) {
    return Effect.succeed(skipped(slot, config, "Missing API key"));
  }
  return slot === "memory_embedding" ? probeEmbedding(slot, config) : probeChat(slot, config);
};

const runRuntimeProviderSelfChecks = Effect.fn("runRuntimeProviderSelfChecks")(function* (input: {
  chatConfig: ProviderConfig;
  memoryEmbeddingConfig: ProviderConfig;
  memoryReasoningConfig: ProviderConfig;
}) {
  const checks = yield* Effect.all(
    [
      runProviderCheck("chat", input.chatConfig),
      runProviderCheck("memory_embedding", input.memoryEmbeddingConfig),
      runProviderCheck("memory_reasoning", input.memoryReasoningConfig),
    ],
    { concurrency: 3 }
  );
  return yield* Schema.decodeUnknownEffect(runtimeProviderChecksSchema)({
    checks,
  });
});

export { runRuntimeProviderSelfChecks };
