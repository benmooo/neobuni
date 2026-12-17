import { describe, expect, it } from "@effect/vitest";
import { HttpStatusError, HttpTimeoutError } from "@neobuni/contracts";
import { Effect, Fiber, Layer } from "effect";
import { TestClock } from "effect/testing";

import { HttpClient } from "../effect/http";
import { ProviderService } from "./ProviderService";

const jsonResponse = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
const parseBody = (init?: RequestInit): Record<string, unknown> => JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
const config = { apiKey: "test-key", model: "model" } as const;
const messages = [{ role: "user" as const, content: "hi" }];
const statusError = (status: number, extra: Partial<ConstructorParameters<typeof HttpStatusError>[0]> = {}) =>
  new HttpStatusError({
    operation: "createChatCompletion",
    status,
    message: `Request failed with status ${status}`,
    retryable: false,
    ...extra,
  });
const serviceOf = (layer: Layer.Layer<ProviderService>) => ProviderService.pipe(Effect.provide(layer));

describe("createEmbedding", () => {
  it.effect("posts expected embedding payloads", () =>
    Effect.gen(function* () {
      const cases = [
        {
          config: {
            apiKey: "test-key",
            model: "openai/text-embedding-3-small",
            baseUrl: "https://openrouter.ai/api/v1",
            dimensions: 1024,
          },
          expected: {
            model: "openai/text-embedding-3-small",
            input: "hello world",
            encoding_format: "float",
            dimensions: 1024,
          },
          url: "https://openrouter.ai/api/v1/embeddings",
        },
        {
          config: {
            apiKey: "test-key",
            model: "text-embedding-v4",
            baseUrl: "https://example.com/v1",
          },
          expected: {
            model: "text-embedding-v4",
            input: "hello world",
            encoding_format: "float",
          },
          url: "https://example.com/v1/embeddings",
        },
      ];
      for (const item of cases) {
        let requestBody: Record<string, unknown> | undefined;
        let requestedUrl = "";
        const layer = ProviderService.layerTest({
          request: (requestInput, init) => {
            requestedUrl = String(requestInput);
            requestBody = parseBody(init);
            return Effect.succeed(jsonResponse({ data: [{ embedding: [0.1, 0.2, 0.3] }] }));
          },
        });
        const service = yield* serviceOf(layer);
        const embedding = yield* service.createEmbedding(item.config, "hello world");
        expect(embedding).toEqual([0.1, 0.2, 0.3]);
        expect(requestedUrl).toBe(item.url);
        expect(requestBody).toEqual(item.expected);
      }
    })
  );

  it.effect("rejects invalid config before calling and fails on empty responses", () =>
    Effect.gen(function* () {
      let calls = 0;
      const layer = ProviderService.layerTest({
        request: () => {
          calls += 1;
          return Effect.succeed(jsonResponse({ data: [] }));
        },
      });
      const service = yield* serviceOf(layer);
      const validationError = yield* service.createEmbedding({ apiKey: "   ", model: "model" }, "hello").pipe(Effect.flip);
      expect(validationError._tag).toBe("ValidationError");
      expect(calls).toBe(0);
      const missingError = yield* service.createEmbedding({ apiKey: "test-key", model: "text-embedding-v4" }, "hello").pipe(Effect.flip);
      expect(missingError).toMatchObject({
        _tag: "ProviderError",
        operation: "createEmbedding",
        retryable: false,
      });
      expect(calls).toBe(1);
    })
  );
});

describe("createChatCompletion", () => {
  it.effect("forwards headers and reads array content parts", () =>
    Effect.gen(function* () {
      let requestHeaders: Record<string, string> = {};
      let calls = 0;
      const layer = ProviderService.layerTest({
        request: (_input, init) => {
          calls += 1;
          const headers = new Headers(init?.headers);
          requestHeaders = {
            authorization: headers.get("Authorization") ?? "",
            session: headers.get("x-opencode-session") ?? "",
            userAgent: headers.get("User-Agent") ?? "",
          };
          return Effect.succeed(
            jsonResponse({
              choices: [
                {
                  message: {
                    content: calls === 1 ? "ok" : [{ text: "hel" }, "lo"],
                  },
                },
              ],
            })
          );
        },
      });
      const service = yield* serviceOf(layer);
      const text = yield* service.createChatCompletion(
        {
          ...config,
          model: "glm-5.3-flash",
          baseUrl: "https://opencode.ai/inference/openai/v1",
          headers: {
            "User-Agent": "neobuni/1.0",
            "x-opencode-session": "study:profile-1",
          },
        },
        messages
      );
      expect(text).toBe("ok");
      expect(requestHeaders).toEqual({
        authorization: "Bearer test-key",
        session: "study:profile-1",
        userAgent: "neobuni/1.0",
      });
      expect(yield* service.createChatCompletion(config, messages)).toBe("hello");
    })
  );

  it.effect("retries without temperature when the provider rejects it", () =>
    Effect.gen(function* () {
      const bodies: Record<string, unknown>[] = [];
      const layer = ProviderService.layerTest({
        request: (_input, init) => {
          const body = parseBody(init);
          bodies.push(body);
          return "temperature" in body
            ? Effect.fail(
                statusError(400, {
                  body: JSON.stringify({
                    error: {
                      type: "invalid_request_error",
                      message: "invalid temperature: only 1 is allowed",
                    },
                  }),
                })
              )
            : Effect.succeed(jsonResponse({ choices: [{ message: { content: "ok" } }] }));
        },
      });
      const service = yield* serviceOf(layer);
      const text = yield* service.createChatCompletion(
        {
          ...config,
          model: "kimi-k2.7-code",
          baseUrl: "https://opencode.ai/inference/go/openai/v1",
        },
        messages,
        { temperature: 0.2 }
      );
      expect(text).toBe("ok");
      expect(bodies).toHaveLength(2);
      expect(bodies[0]?.temperature).toBe(0.2);
      expect(bodies[1]).not.toHaveProperty("temperature");
    })
  );

  it.effect("does not retry on unrelated 400 responses", () =>
    Effect.gen(function* () {
      let calls = 0;
      const layer = ProviderService.layerTest({
        request: () => {
          calls += 1;
          return Effect.fail(
            statusError(400, {
              body: JSON.stringify({ error: { message: "model not found" } }),
            })
          );
        },
      });
      const service = yield* serviceOf(layer);
      const error = yield* service.createChatCompletion(config, messages).pipe(Effect.flip);
      expect(error).toMatchObject({
        _tag: "ProviderError",
        status: 400,
        retryable: false,
      });
      expect(calls).toBe(1);
    })
  );

  it.effect.each([
    [
      new HttpTimeoutError({
        operation: "createChatCompletion",
        message: "Request timed out after 30000ms",
        timeoutMs: 30_000,
      }),
      { _tag: "ProviderTimeoutError", timeoutMs: 30_000 },
    ],
    [
      statusError(429, {
        body: "rate limited",
        retryAfterMs: 500,
        retryable: true,
      }),
      { _tag: "ProviderRateLimitError", retryAfterMs: 500 },
    ],
  ] as const)("maps provider failures (%#)", ([httpError, expected]) =>
    Effect.gen(function* () {
      const layer = ProviderService.layerTest({
        request: () => Effect.fail(httpError),
      });
      const service = yield* serviceOf(layer);
      const error = yield* service.createChatCompletion(config, messages).pipe(Effect.flip);
      expect(error).toMatchObject(expected);
    })
  );

  it.effect("retries retryable status failures through HttpClient", () =>
    Effect.gen(function* () {
      let calls = 0;
      const mockFetch = (() => {
        calls += 1;
        return Promise.resolve(
          calls < 3
            ? new Response("busy", { status: 503 })
            : jsonResponse({
                choices: [{ message: { content: "recovered" } }],
              })
        );
      }) as unknown as typeof fetch;
      const layer = ProviderService.layer.pipe(Layer.provide(HttpClient.layerFromFetch(mockFetch)));
      const service = yield* serviceOf(layer);
      const fiber = yield* Effect.forkChild(service.createChatCompletion(config, messages));
      for (let index = 0; index < 5; index += 1) {
        yield* TestClock.adjust("1 minute");
      }
      expect(yield* Fiber.join(fiber)).toBe("recovered");
      expect(calls).toBe(3);
    })
  );
});
