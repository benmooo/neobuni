import { expect, layer } from "@effect/vitest";
import { Effect } from "effect";

import { resetTables, seedTestConversation, seedTestProfile, testDatabaseLayer } from "../testing/test-database";
import { getStoredFeishuConfig, upsertFeishuConfig } from "./feishu-config";
import {
  createExternalConversationBinding,
  getExternalConversationBinding,
  getMessagingIntegrationByPlatformAppId,
  getMessagingIntegrationByWebhookSecret,
  getStoredMessagingPlatformConfig,
  listStoredMessagingTargets,
  recordExternalEventReceipt,
  touchExternalConversationBinding,
  upsertMessagingPlatformConfig,
} from "./messaging-config";
import { getStoredQqConfig, upsertQqConfig } from "./qq-config";

const reset = () =>
  resetTables(
    "external_event_receipts",
    "external_conversation_bindings",
    "messaging_targets",
    "messaging_integrations",
    "conversations",
    "profiles",
    "`user`"
  );

const seed = () =>
  Effect.gen(function* () {
    yield* seedTestProfile({
      userName: "Messaging Test User",
      email: "messaging-test@example.com",
      profileName: "Messaging Test Profile",
    });
    yield* seedTestConversation({ title: "Discord Friends Room", modelKey: "gpt-5" });
  });

const scope = {
  profileId: "profile-1",
  platform: "discord" as const,
  scopeType: "guild_channel" as const,
  scopeKey: "guild-1:channel-1",
};

layer(testDatabaseLayer("messaging-config"))("messaging-config repo", (it) => {
  it.effect("upserts and reloads discord messaging config with targets", () =>
    Effect.gen(function* () {
      yield* reset();
      yield* seed();
      const stored = yield* upsertMessagingPlatformConfig("profile-1", "discord", {
        enabled: true,
        botToken: "discord_bot_token_123",
        appId: "discord_app_123",
        publicKey: "a".repeat(64),
        webhookSecret: "",
        metadata: { install: "manual" },
        targets: [
          {
            alias: "friends_room",
            label: "Friends Room",
            targetType: "channel",
            targetId: "123456789012345678",
            enabled: true,
            metadata: { guildId: "guild-1" },
          },
        ],
      });
      const reloaded = yield* getStoredMessagingPlatformConfig("profile-1", "discord");
      const storedTargets = yield* listStoredMessagingTargets("profile-1", "discord");
      const byAppId = yield* getMessagingIntegrationByPlatformAppId("discord", "discord_app_123");
      expect(stored?.enabled).toBe(true);
      expect(reloaded?.appId).toBe("discord_app_123");
      expect(reloaded?.targets).toHaveLength(1);
      expect(storedTargets).toEqual([
        {
          platform: "discord",
          alias: "friends_room",
          label: "Friends Room",
          targetType: "channel",
          targetId: "123456789012345678",
          enabled: true,
          metadata: { guildId: "guild-1" },
        },
      ]);
      expect(byAppId?.profileId).toBe("profile-1");
      expect(byAppId?.platform).toBe("discord");
    })
  );

  it.effect("upserts and reloads telegram messaging config with webhook lookup", () =>
    Effect.gen(function* () {
      yield* reset();
      yield* seed();
      const stored = yield* upsertMessagingPlatformConfig("profile-1", "telegram", {
        enabled: true,
        botToken: "telegram_bot_token_123",
        appId: "",
        publicKey: "",
        webhookSecret: "telegram-secret",
        metadata: { botUsername: "buni_bot" },
        targets: [
          {
            alias: "friends_group",
            label: "Friends Group",
            targetType: "supergroup",
            targetId: "-1001234567890",
            enabled: true,
            metadata: {},
          },
        ],
      });
      const reloaded = yield* getStoredMessagingPlatformConfig("profile-1", "telegram");
      const byWebhookSecret = yield* getMessagingIntegrationByWebhookSecret("telegram", "telegram-secret");
      expect(stored?.enabled).toBe(true);
      expect(reloaded?.webhookSecret).toBe("telegram-secret");
      expect(reloaded?.targets).toHaveLength(1);
      expect(reloaded?.targets[0]).toMatchObject({
        platform: "telegram",
        alias: "friends_group",
        targetId: "-1001234567890",
      });
      expect(byWebhookSecret?.profileId).toBe("profile-1");
      expect(byWebhookSecret?.platform).toBe("telegram");
    })
  );

  it.effect("bridges feishu config through generic messaging storage", () =>
    Effect.gen(function* () {
      yield* reset();
      yield* seed();
      const stored = yield* upsertFeishuConfig("profile-1", {
        enabled: true,
        appId: "feishu_app_123",
        appSecret: "feishu_secret_123",
        baseUrl: "https://open.feishu.cn/open-apis",
        targets: [
          {
            alias: "daily_sync",
            label: "Daily Sync",
            receiveIdType: "chat_id",
            receiveId: "oc_test_chat",
            enabled: true,
          },
        ],
      });
      const reloaded = yield* getStoredFeishuConfig("profile-1");
      const generic = yield* getStoredMessagingPlatformConfig("profile-1", "feishu");
      expect(stored?.appId).toBe("feishu_app_123");
      expect(reloaded?.appSecret).toBe("feishu_secret_123");
      expect(reloaded?.targets).toEqual([
        {
          alias: "daily_sync",
          label: "Daily Sync",
          receiveIdType: "chat_id",
          receiveId: "oc_test_chat",
          enabled: true,
        },
      ]);
      expect(generic?.platform).toBe("feishu");
      expect(generic?.appId).toBe("feishu_app_123");
      expect(generic?.appSecret).toBe("feishu_secret_123");
      expect(generic?.baseUrl).toBe("https://open.feishu.cn/open-apis");
      expect(generic?.targets).toEqual([
        {
          platform: "feishu",
          alias: "daily_sync",
          label: "Daily Sync",
          targetType: "chat_id",
          targetId: "oc_test_chat",
          enabled: true,
          metadata: {},
        },
      ]);
    })
  );

  it.effect("bridges qq config through generic messaging storage", () =>
    Effect.gen(function* () {
      yield* reset();
      yield* seed();
      const stored = yield* upsertQqConfig("profile-1", {
        enabled: true,
        appId: "qq_app_123",
        appSecret: "qq_secret_123",
        baseUrl: "https://api.sgroup.qq.com",
        targets: [
          {
            alias: "family_group",
            label: "Family Group",
            targetType: "group_openid",
            targetId: "group_openid_123",
            enabled: true,
          },
        ],
      });
      const reloaded = yield* getStoredQqConfig("profile-1");
      const generic = yield* getStoredMessagingPlatformConfig("profile-1", "qq");
      expect(stored?.appId).toBe("qq_app_123");
      expect(reloaded?.appSecret).toBe("qq_secret_123");
      expect(reloaded?.targets).toEqual([
        {
          alias: "family_group",
          label: "Family Group",
          targetType: "group_openid",
          targetId: "group_openid_123",
          enabled: true,
        },
      ]);
      expect(generic?.platform).toBe("qq");
      expect(generic?.appId).toBe("qq_app_123");
      expect(generic?.appSecret).toBe("qq_secret_123");
      expect(generic?.baseUrl).toBe("https://api.sgroup.qq.com");
      expect(generic?.targets).toEqual([
        {
          platform: "qq",
          alias: "family_group",
          label: "Family Group",
          targetType: "group_openid",
          targetId: "group_openid_123",
          enabled: true,
          metadata: {},
        },
      ]);
    })
  );

  it.effect("creates and touches an external conversation binding", () =>
    Effect.gen(function* () {
      yield* reset();
      yield* seed();
      const created = yield* createExternalConversationBinding({
        ...scope,
        conversationId: "conversation-1",
      });
      const touched = yield* touchExternalConversationBinding({
        ...scope,
        lastInboundAt: "2026-06-15T00:10:00.000Z",
      });
      const reloaded = yield* getExternalConversationBinding(scope);
      expect(created.conversationId).toBe("conversation-1");
      expect(touched?.lastInboundAt).toBe("2026-06-15T00:10:00.000Z");
      expect(reloaded?.scopeKey).toBe("guild-1:channel-1");
    })
  );

  it.effect("records event receipts once per profile platform and event id", () =>
    Effect.gen(function* () {
      yield* reset();
      yield* seed();
      const input = { profileId: "profile-1", platform: "discord" as const, eventId: "interaction-1" };
      const first = yield* recordExternalEventReceipt(input);
      const second = yield* recordExternalEventReceipt(input);
      expect(first.inserted).toBe(true);
      expect(first.receipt.eventId).toBe("interaction-1");
      expect(second.inserted).toBe(false);
      expect(second.receipt.eventId).toBe("interaction-1");
    })
  );
});
