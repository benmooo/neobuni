import { describe, expect, it } from "@effect/vitest";
import { HttpStatusError } from "@neobuni/contracts";
import { Effect } from "effect";
import { buildOpenCodeHeaders, resolveOpenCodeModelsUrl } from "./opencode";
import { ProviderService } from "./ProviderService";

const jsonResponse = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

describe("OpenCode helpers", () => {
  it("builds client headers with the session id", () => {
    expect(buildOpenCodeHeaders({ sessionId: "thread-123" })).toEqual({
      "User-Agent": "neobuni/1.0",
      "x-opencode-session": "thread-123",
    });
  });

  it("resolves catalogue URLs from configured inference base URLs", () => {
    const cases = [
      ["https://opencode.ai/inference/openai/v1", "https://opencode.ai/inference/v1/models"],
      ["https://opencode.ai/inference/go/openai/v1", "https://opencode.ai/inference/go/v1/models"],
      ["", "https://opencode.ai/inference/go/v1/models"],
      [undefined, "https://opencode.ai/inference/go/v1/models"],
      ["https://proxy.example.com/v1", "https://proxy.example.com/v1/v1/models"],
    ] as const;
    for (const [baseUrl, expected] of cases) {
      expect(resolveOpenCodeModelsUrl(baseUrl)).toBe(expected);
    }
  });
});

describe("listOpenCodeModels", () => {
  it.effect("returns a deduplicated, sorted model list with client headers", () => {
    let requestedUrl = "";
    let userAgent = "";
    const layer = ProviderService.layerTest({
      request: (input, init) => {
        requestedUrl = String(input);
        userAgent = new Headers(init?.headers).get("User-Agent") ?? "";
        return Effect.succeed(
          jsonResponse({
            object: "list",
            data: [{ id: "kimi-k3" }, { id: "glm-5.3-flash" }, { id: " kimi-k3 " }],
          })
        );
      },
    });
    return Effect.gen(function* () {
      const service = yield* ProviderService;
      const models = yield* service.listOpenCodeModels({ baseUrl: "" });
      expect(requestedUrl).toBe("https://opencode.ai/inference/go/v1/models");
      expect(userAgent).toBe("neobuni/1.0");
      expect(models).toEqual(["glm-5.3-flash", "kimi-k3"]);
    }).pipe(Effect.provide(layer));
  });

  it.effect("surfaces a typed ProviderError when the request fails", () => {
    const layer = ProviderService.layerTest({
      request: () =>
        Effect.fail(
          new HttpStatusError({
            operation: "listOpenCodeModels",
            status: 503,
            message: "Request failed with status 503",
            body: "nope",
            retryable: true,
          })
        ),
    });
    return Effect.gen(function* () {
      const service = yield* ProviderService;
      const error = yield* service.listOpenCodeModels().pipe(Effect.flip);
      expect(error).toMatchObject({
        _tag: "ProviderError",
        provider: "opencode",
        status: 503,
        retryable: true,
      });
    }).pipe(Effect.provide(layer));
  });
});
