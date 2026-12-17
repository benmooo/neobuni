import { expect, layer } from "@effect/vitest";
import { Effect } from "effect";

import { resetTables, seedTestBinding, seedTestConversation, seedTestMessage, seedTestProfile, testDatabaseLayer } from "../testing/test-database";
import { getConversation, listConversations } from "./conversations";
import { resolveDiscordExternalConversationWindow } from "./discord-external-conversations";
import { listMessages } from "./messages";
import { getExternalConversationBinding } from "./messaging-config";

const reset = () => resetTables("external_conversation_bindings", "messages", "runtime_turns", "conversations", "profiles", "`user`");

const seed = () =>
  seedTestProfile({
    userName: "Discord External Conversation User",
    email: "discord-window-test@example.com",
    profileName: "Discord External Conversation Profile",
    createdAt: "2026-07-02T08:00:00.000Z",
  });

const discordTitle = "[discord] guild-1:channel-1";
const scopeKey = "guild-1:channel-1";

const seedDiscordConversation = (input?: { status?: string }) =>
  seedTestConversation({
    id: "conversation-1",
    title: discordTitle,
    hidden: 1,
    status: input?.status,
    createdAt: "2026-07-02T08:00:00.000Z",
  });

layer(testDatabaseLayer("discord-external-conversations"))("discord external conversations repo", (it) => {
  it.effect("creates the first hidden discord window when no binding exists", () =>
    Effect.gen(function* () {
      yield* reset();
      yield* seed();
      const result = yield* resolveDiscordExternalConversationWindow({
        profileId: "profile-1",
        scopeKey,
        now: "2026-07-02T09:00:00.000Z",
      });
      const binding = yield* getExternalConversationBinding({
        profileId: "profile-1",
        platform: "discord",
        scopeType: "guild_channel",
        scopeKey,
      });
      const conversation = yield* getConversation(result.conversationId, {
        includeHidden: true,
      });
      expect(result).toMatchObject({
        lifecycle: "created",
        rolloverReason: null,
        previousConversationId: null,
      });
      expect(binding?.conversationId).toBe(result.conversationId);
      expect(binding?.lastInboundAt).toBe("2026-07-02T09:00:00.000Z");
      expect(conversation).toMatchObject({
        id: result.conversationId,
        hidden: true,
        status: "active",
        title: discordTitle,
      });
    })
  );

  it.effect("reuses the active discord window when no rollover threshold is reached", () =>
    Effect.gen(function* () {
      yield* reset();
      yield* seed();
      const conversationId = yield* seedDiscordConversation();
      yield* seedTestBinding({ conversationId });
      yield* seedTestMessage({
        id: "message-1",
        conversationId,
        content: "hello",
        createdAt: "2026-07-02T08:00:00.000Z",
      });
      const result = yield* resolveDiscordExternalConversationWindow({
        profileId: "profile-1",
        scopeKey,
        now: "2026-07-02T08:05:00.000Z",
      });
      expect(result).toMatchObject({
        lifecycle: "reused",
        conversationId,
        rolloverReason: null,
        previousConversationId: null,
      });
    })
  );

  it.effect("rolls over an existing discord window, seeds the tail, and rebinds the scope", () =>
    Effect.gen(function* () {
      yield* reset();
      yield* seed();
      const conversationId = yield* seedDiscordConversation();
      yield* seedTestBinding({ conversationId });
      yield* seedTestMessage({
        id: "message-1",
        conversationId,
        role: "system",
        content: "system prompt",
        createdAt: "2026-07-02T08:00:00.000Z",
      });
      yield* seedTestMessage({
        id: "message-2",
        conversationId,
        content: "u1",
        createdAt: "2026-07-02T08:01:00.000Z",
      });
      yield* seedTestMessage({
        id: "message-3",
        conversationId,
        role: "assistant",
        kind: "generated",
        content: "a1",
        createdAt: "2026-07-02T08:02:00.000Z",
      });
      yield* seedTestMessage({
        id: "message-4",
        conversationId,
        content: "u2",
        createdAt: "2026-07-02T08:03:00.000Z",
      });
      const result = yield* resolveDiscordExternalConversationWindow({
        profileId: "profile-1",
        scopeKey,
        now: "2026-07-02T08:10:00.000Z",
        limits: {
          maxWindowMessageCount: 3,
          maxWindowEstimatedTokens: 24_000,
          maxWindowIdleMs: 72 * 60 * 60 * 1000,
          seedMessageCount: 2,
        },
      });
      const reloadedBinding = yield* getExternalConversationBinding({
        profileId: "profile-1",
        platform: "discord",
        scopeType: "guild_channel",
        scopeKey,
      });
      const oldConversation = yield* getConversation(conversationId, {
        includeHidden: true,
      });
      const newConversation = yield* getConversation(result.conversationId, {
        includeHidden: true,
      });
      const seededMessages = yield* listMessages(result.conversationId);
      expect(result.lifecycle).toBe("rolled_over");
      expect(result.previousConversationId).toBe(conversationId);
      expect(result.rolloverReason).toBe("message_count");
      expect(result.conversationId).not.toBe(conversationId);
      expect(reloadedBinding?.conversationId).toBe(result.conversationId);
      expect(reloadedBinding?.lastInboundAt).toBe("2026-07-02T08:10:00.000Z");
      expect(oldConversation?.status).toBe("archived");
      expect(newConversation).toMatchObject({
        id: result.conversationId,
        hidden: true,
        status: "active",
      });
      expect(seededMessages).toHaveLength(2);
      expect(seededMessages.map((message) => message.content)).toEqual(["a1", "u2"]);
      expect(seededMessages[0]?.metadata).toMatchObject({
        rollover: {
          kind: "seed_copy",
          sourceConversationId: conversationId,
          sourceMessageId: "message-3",
        },
      });
    })
  );

  it.effect("repairs a stale binding when it points at an archived conversation", () =>
    Effect.gen(function* () {
      yield* reset();
      yield* seed();
      const conversationId = yield* seedDiscordConversation({ status: "archived" });
      yield* seedTestBinding({ conversationId });
      const result = yield* resolveDiscordExternalConversationWindow({
        profileId: "profile-1",
        scopeKey,
        now: "2026-07-02T09:00:00.000Z",
      });
      const reloadedBinding = yield* getExternalConversationBinding({
        profileId: "profile-1",
        platform: "discord",
        scopeType: "guild_channel",
        scopeKey,
      });
      const allConversations = yield* listConversations("profile-1", {
        includeHidden: true,
      });
      expect(result).toMatchObject({
        lifecycle: "repaired",
        previousConversationId: conversationId,
        rolloverReason: null,
      });
      expect(reloadedBinding?.conversationId).toBe(result.conversationId);
      expect(allConversations).toHaveLength(2);
    })
  );
});
