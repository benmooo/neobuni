import { describe, expect, it } from "@effect/vitest";
import { Database } from "@neobuni/db";
import { Effect, Layer } from "effect";

import { HttpClient } from "../effect/http";
import { type FeishuIntegrationConfig, FeishuService } from "./feishu";
import { FeishuToolSuiteService } from "./feishu-tool-suite";
import { seedProfile, setupTestSchema, testDatabaseLayer } from "./test-support";

const baseConfig: FeishuIntegrationConfig = {
  appId: "cli_test_app",
  appSecret: "cli_test_secret",
  baseUrl: "https://feishu.example.com/open-apis",
  targetsJson: JSON.stringify({
    daily_sync: {
      label: "Daily Sync Group",
      receiveIdType: "chat_id",
      receiveId: "oc_test_chat",
    },
  }),
};

const makeLayer = (config: FeishuIntegrationConfig) => {
  const feishuLayer = FeishuService.layerFromConfig(config).pipe(
    Layer.provide(
      HttpClient.layerTest({
        request: () => Effect.die("unexpected HTTP request"),
      })
    ),
    Layer.provideMerge(testDatabaseLayer())
  );
  return FeishuToolSuiteService.layer.pipe(Layer.provideMerge(feishuLayer));
};

const insertFeishuTarget = (input: { profileId: string; alias: string; label: string; receiveId: string }) =>
  Effect.gen(function* () {
    const database = yield* Database;
    const now = "2026-05-01T00:00:00.000Z";
    yield* Effect.promise(() =>
      database.client.execute({
        sql: "INSERT INTO messaging_targets (id, profile_id, platform, alias, label, target_type, target_id, enabled, metadata_json, created_at, updated_at) VALUES (?, ?, 'feishu', ?, ?, 'chat_id', ?, 1, '{}', ?, ?)",
        args: [crypto.randomUUID(), input.profileId, input.alias, input.label, input.receiveId, now, now],
      })
    );
  });

const insertDeliveryEvent = (profileId: string) =>
  Effect.gen(function* () {
    const database = yield* Database;
    yield* Effect.promise(() =>
      database.client.execute({
        sql: "INSERT INTO events (id, profile_id, type, payload_json, created_at) VALUES (?, ?, 'tool.send_feishu_message', ?, ?)",
        args: [
          crypto.randomUUID(),
          profileId,
          JSON.stringify({
            targetAlias: "daily_sync",
            receiveIdType: "chat_id",
            receiveId: "oc_test_chat",
            messageId: "om_message_123",
            preview: "Reflection report ready",
            conversationId: "conversation-1",
            turnId: "turn-1",
          }),
          "2026-05-02T00:00:00.000Z",
        ],
      })
    );
  });

describe("feishu tool suite", () => {
  it.effect("lists configured Feishu targets with redacted ids", () =>
    Effect.gen(function* () {
      yield* setupTestSchema;
      const toolSuite = yield* FeishuToolSuiteService;
      const result = yield* toolSuite.listTargetsFromRequest({
        profileId: "profile-feishu-tool-suite-1",
      });
      expect(result.count).toBe(1);
      expect(result.items[0]?.alias).toBe("daily_sync");
      expect(result.items[0]?.receiveIdPreview).toContain("...");
    }).pipe(Effect.provide(makeLayer(baseConfig)))
  );

  it.effect("lists DB-backed targets even when app credentials are absent", () =>
    Effect.gen(function* () {
      yield* setupTestSchema;
      yield* seedProfile("profile-feishu-tool-suite-1");
      yield* insertFeishuTarget({
        profileId: "profile-feishu-tool-suite-1",
        alias: "db_daily_sync",
        label: "DB Daily Sync",
        receiveId: "oc_db_chat",
      });
      const toolSuite = yield* FeishuToolSuiteService;
      const result = yield* toolSuite.listTargetsFromRequest({
        profileId: "profile-feishu-tool-suite-1",
      });
      expect(result.count).toBe(1);
      expect(result.items[0]).toMatchObject({
        alias: "db_daily_sync",
        label: "DB Daily Sync",
      });
    }).pipe(Effect.provide(makeLayer({ appId: "", appSecret: "", baseUrl: "" })))
  );

  it.effect("lists Feishu delivery logs from events", () =>
    Effect.gen(function* () {
      yield* setupTestSchema;
      yield* seedProfile("profile-feishu-tool-suite-1");
      yield* insertDeliveryEvent("profile-feishu-tool-suite-1");
      const toolSuite = yield* FeishuToolSuiteService;
      const result = yield* toolSuite.listDeliveryLogsFromRequest({
        profileId: "profile-feishu-tool-suite-1",
        request: { limit: 10 },
      });
      expect(result.count).toBe(1);
      expect(result.items[0]).toMatchObject({
        targetAlias: "daily_sync",
        messageId: "om_message_123",
        preview: "Reflection report ready",
      });
      expect(result.items[0]?.receiveIdPreview).toContain("...");
    }).pipe(Effect.provide(makeLayer(baseConfig)))
  );
});
