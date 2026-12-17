import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";

import { HttpClient, type HttpClientShape } from "../effect/http";
import { type QqIntegrationConfig, QqService } from "./qq";
import { setupTestSchema, testDatabaseLayer } from "./test-support";

const baseConfig: QqIntegrationConfig = {
  appId: "qq_app_123",
  appSecret: "qq_secret_123",
  baseUrl: "https://api.sgroup.qq.com",
  targetsJson: JSON.stringify({
    family_group: {
      targetType: "group_openid",
      targetId: "group_openid_123",
    },
    best_friend: {
      targetType: "user_openid",
      targetId: "user_openid_456",
    },
  }),
};

const makeLayer = (config: QqIntegrationConfig, request: HttpClientShape["request"]) =>
  QqService.layerFromConfig(config).pipe(Layer.provide(HttpClient.layerTest({ request })), Layer.provideMerge(testDatabaseLayer()));

const jsonResponse = (payload: unknown) =>
  new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

const withCalls = (
  handler: (url: string) => Response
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
      const headers = Object.fromEntries(Object.entries(init?.headers ?? {}).map(([key, value]) => [key, String(value)]));
      calls.push({
        url,
        method: init?.method ?? "GET",
        body: typeof init?.body === "string" ? init.body : "",
        headers,
      });
      return Effect.succeed(handler(url));
    },
  };
};

describe("qq integration", () => {
  it.effect("sends a group text message through a resolved alias", () => {
    const { calls, request } = withCalls((url) =>
      url === "https://bots.qq.com/app/getAppAccessToken"
        ? jsonResponse({ access_token: "qq_access_token_123", expires_in: 7200 })
        : jsonResponse({ id: "qq_message_123", timestamp: 1_716_000_000 })
    );
    return Effect.gen(function* () {
      yield* setupTestSchema;
      const qq = yield* QqService;
      const result = yield* qq.sendMessage("profile-qq-test-1", {
        targetAlias: "family_group",
        message: { type: "text", text: "今晚八点吃饭" },
      });
      expect(result).toMatchObject({
        delivered: true,
        messageId: "qq_message_123",
        deliveryMode: "active",
        messageType: "text",
        target: {
          alias: "family_group",
          targetType: "group_openid",
          targetId: "group_openid_123",
        },
      });
      expect(calls).toHaveLength(2);
      expect(calls[0]?.url).toBe("https://bots.qq.com/app/getAppAccessToken");
      expect(calls[1]?.url).toBe("https://api.sgroup.qq.com/v2/groups/group_openid_123/messages");
      expect(calls[1]?.headers.Authorization).toBe("QQBot qq_access_token_123");
      expect(JSON.parse(calls[1]?.body ?? "{}")).toEqual({
        content: "今晚八点吃饭",
        msg_type: 0,
      });
    }).pipe(Effect.provide(makeLayer(baseConfig, request)));
  });

  it.effect("uses the only enabled target with passive reply context", () => {
    const { calls, request } = withCalls((url) =>
      url === "https://bots.qq.com/app/getAppAccessToken"
        ? jsonResponse({ access_token: "qq_access_token_456", expires_in: 7200 })
        : jsonResponse({ id: "qq_message_456", timestamp: 1_716_000_100 })
    );
    return Effect.gen(function* () {
      yield* setupTestSchema;
      const qq = yield* QqService;
      const result = yield* qq.sendMessage("profile-qq-test-1", {
        message: { type: "text", text: "收到，我来处理" },
        eventId: "event_123",
        msgId: "msg_123",
        msgSeq: 2,
      });
      expect(result).toMatchObject({
        delivered: true,
        messageId: "qq_message_456",
        deliveryMode: "passive",
        target: {
          alias: "best_friend",
          targetType: "user_openid",
          targetId: "user_openid_456",
        },
      });
      expect(calls[1]?.url).toBe("https://api.sgroup.qq.com/v2/users/user_openid_456/messages");
      expect(JSON.parse(calls[1]?.body ?? "{}")).toEqual({
        content: "收到，我来处理",
        msg_type: 0,
        event_id: "event_123",
        msg_id: "msg_123",
        msg_seq: 2,
      });
    }).pipe(
      Effect.provide(
        makeLayer(
          {
            ...baseConfig,
            targetsJson: JSON.stringify({
              best_friend: {
                targetType: "user_openid",
                targetId: "user_openid_456",
              },
            }),
          },
          request
        )
      )
    );
  });

  it.effect("lists enabled targets with masked ids", () =>
    Effect.gen(function* () {
      yield* setupTestSchema;
      const qq = yield* QqService;
      const result = yield* qq.listTargets("profile-qq-test-1");
      expect(result).toEqual([
        {
          alias: "family_group",
          label: null,
          targetType: "group_openid",
          targetIdPreview: "grou...3456",
        },
      ]);
    }).pipe(
      Effect.provide(
        makeLayer(
          {
            ...baseConfig,
            targetsJson: JSON.stringify({
              family_group: {
                targetType: "group_openid",
                targetId: "group_openid_123456",
              },
              disabled_target: {
                targetType: "user_openid",
                targetId: "user_openid_999999",
                enabled: false,
              },
            }),
          },
          () => Effect.die("unexpected HTTP request")
        )
      )
    )
  );
});
