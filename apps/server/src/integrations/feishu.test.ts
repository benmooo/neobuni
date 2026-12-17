import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";

import { HttpClient, type HttpClientShape } from "../effect/http";
import { type FeishuIntegrationConfig, FeishuService } from "./feishu";
import { setupTestSchema, testDatabaseLayer } from "./test-support";

const baseConfig: FeishuIntegrationConfig = {
  appId: "cli_test_app",
  appSecret: "cli_test_secret",
  baseUrl: "https://feishu.example.com/open-apis",
  targetsJson: JSON.stringify({
    daily_sync: { receiveIdType: "chat_id", receiveId: "oc_test_chat" },
  }),
};

const makeLayer = (config: FeishuIntegrationConfig, request: HttpClientShape["request"]) =>
  FeishuService.layerFromConfig(config).pipe(Layer.provide(HttpClient.layerTest({ request })), Layer.provideMerge(testDatabaseLayer()));

const jsonResponse = (payload: unknown) =>
  new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

const withCalls = (
  handler: (url: string, body: string, headers: Record<string, string>) => Response
): {
  calls: Array<{
    url: string;
    method: string;
    body: string;
    headers: Record<string, string>;
  }>;
  request: HttpClientShape["request"];
} => {
  const calls: Array<{
    url: string;
    method: string;
    body: string;
    headers: Record<string, string>;
  }> = [];
  return {
    calls,
    request: (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? init.body : "";
      const headers = Object.fromEntries(Object.entries(init?.headers ?? {}).map(([key, value]) => [key, String(value)]));
      calls.push({ url, method, body, headers });
      return Effect.succeed(handler(url, body, headers));
    },
  };
};

describe("sendFeishuMessage", () => {
  it.effect("fetches a tenant token and sends text through the resolved alias", () => {
    const { calls, request } = withCalls((url) =>
      url.endsWith("/auth/v3/tenant_access_token/internal")
        ? jsonResponse({ tenant_access_token: "tenant_token_123", expire: 7200 })
        : jsonResponse({ data: { message_id: "om_message_123" } })
    );
    return Effect.gen(function* () {
      yield* setupTestSchema;
      const feishu = yield* FeishuService;
      const result = yield* feishu.sendMessage("profile-feishu-test-1", {
        targetAlias: "daily_sync",
        message: { type: "text", text: "Reflection report ready" },
      });
      expect(result).toMatchObject({
        delivered: true,
        messageId: "om_message_123",
        messageType: "text",
        target: {
          alias: "daily_sync",
          receiveIdType: "chat_id",
          receiveId: "oc_test_chat",
        },
      });
      expect(calls).toHaveLength(2);
      expect(calls[0]?.url).toBe("https://feishu.example.com/open-apis/auth/v3/tenant_access_token/internal");
      expect(calls[1]?.url).toBe("https://feishu.example.com/open-apis/im/v1/messages?receive_id_type=chat_id");
      expect(JSON.parse(calls[1]?.body ?? "{}")).toEqual({
        receive_id: "oc_test_chat",
        msg_type: "text",
        content: JSON.stringify({ text: "Reflection report ready" }),
      });
    }).pipe(Effect.provide(makeLayer(baseConfig, request)));
  });

  it.effect("uses the only enabled target when no target fields are provided", () => {
    const { calls, request } = withCalls((url) =>
      url.endsWith("/auth/v3/tenant_access_token/internal")
        ? jsonResponse({ tenant_access_token: "tenant_token_123", expire: 7200 })
        : jsonResponse({ data: { message_id: "om_message_456" } })
    );
    return Effect.gen(function* () {
      yield* setupTestSchema;
      const feishu = yield* FeishuService;
      const result = yield* feishu.sendMessage("profile-feishu-test-1", {
        message: { type: "text", text: "Reflection report ready" },
      });
      expect(result.messageId).toBe("om_message_456");
      expect(result.target.alias).toBe("daily_sync");
      expect(calls).toHaveLength(2);
    }).pipe(Effect.provide(makeLayer(baseConfig, request)));
  });

  it.effect("sends an interactive card message with fallback preview", () => {
    const card = {
      header: {
        title: { tag: "plain_text", content: "Yesterday Daily Report" },
      },
      elements: [{ tag: "markdown", content: "Summary" }],
    };
    const { calls, request } = withCalls((url) =>
      url.endsWith("/auth/v3/tenant_access_token/internal")
        ? jsonResponse({ tenant_access_token: "tenant_token_123", expire: 7200 })
        : jsonResponse({ data: { message_id: "om_message_card_123" } })
    );
    return Effect.gen(function* () {
      yield* setupTestSchema;
      const feishu = yield* FeishuService;
      const result = yield* feishu.sendMessage("profile-feishu-test-1", {
        targetAlias: "daily_sync",
        message: {
          type: "card",
          card,
          fallbackText: "Yesterday Daily Report\n\nSummary",
        },
      });
      expect(result).toMatchObject({
        delivered: true,
        messageId: "om_message_card_123",
        messageType: "card",
        preview: "Yesterday Daily Report\n\nSummary",
      });
      expect(JSON.parse(calls[1]?.body ?? "{}")).toEqual({
        receive_id: "oc_test_chat",
        msg_type: "interactive",
        content: JSON.stringify(card),
      });
    }).pipe(Effect.provide(makeLayer(baseConfig, request)));
  });

  it.effect("caches tenant access tokens across sends", () => {
    const { calls, request } = withCalls((url) =>
      url.endsWith("/auth/v3/tenant_access_token/internal")
        ? jsonResponse({ tenant_access_token: "tenant_token_123", expire: 7200 })
        : jsonResponse({ data: { message_id: "om_message_1" } })
    );
    return Effect.gen(function* () {
      yield* setupTestSchema;
      const feishu = yield* FeishuService;
      yield* feishu.sendMessage("profile-feishu-test-1", {
        message: { type: "text", text: "first" },
      });
      yield* feishu.sendMessage("profile-feishu-test-1", {
        message: { type: "text", text: "second" },
      });
      expect(calls.filter((call) => call.url.includes("tenant_access_token"))).toHaveLength(1);
    }).pipe(Effect.provide(makeLayer(baseConfig, request)));
  });

  it.effect("lists targets with redacted receive ids", () =>
    Effect.gen(function* () {
      yield* setupTestSchema;
      const feishu = yield* FeishuService;
      const targets = yield* feishu.listTargets("profile-feishu-test-1");
      expect(targets).toEqual([
        {
          alias: "daily_sync",
          label: null,
          receiveIdType: "chat_id",
          receiveIdPreview: "oc_t...chat",
        },
      ]);
    }).pipe(Effect.provide(makeLayer(baseConfig, () => Effect.die("unexpected HTTP request"))))
  );
});
