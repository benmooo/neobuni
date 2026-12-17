import { describe, expect, it } from "@effect/vitest";
import type { SendChannelMessageInput } from "@neobuni/contracts";
import { listEvents } from "@neobuni/db";
import { Effect, Layer } from "effect";

import { MessagingService } from "../integrations/messaging";
import { createToolContext, executeOf, withDatabaseRuntime } from "./test-support";

const target = { label: "Friends Room", platform: "discord" as const, targetAlias: "friends_room", targetId: "123456789012345678" };

const makeMessagingLayer = (calls: {
  list: Array<{ profileId: string; platform?: string }>;
  send: Array<{ profileId: string; payload: SendChannelMessageInput }>;
}) =>
  Layer.succeed(
    MessagingService,
    MessagingService.of({
      findMatchingConfiguredTarget: () => Effect.succeed(null),
      listChannelTargets: (profileId, platform) =>
        Effect.sync(() => {
          calls.list.push({ profileId, platform });
          return { count: 1, items: [target] };
        }),
      sendChannelMessage: (profileId, payload) =>
        Effect.sync(() => {
          calls.send.push({ profileId, payload });
          return {
            delivered: true,
            messageId: "discord_message_123",
            preview: "top stories ready",
            target: { platform: "discord" as const, targetAlias: "friends_room", targetId: "123456789012345678" },
          };
        }),
    })
  );

describe("channel tools", () => {
  it.effect("list_channel_targets returns items and appends an event", () => {
    const calls = { list: [] as Array<{ profileId: string; platform?: string }>, send: [] as Array<{ profileId: string; payload: SendChannelMessageInput }> };
    return withDatabaseRuntime(makeMessagingLayer(calls), (harness) =>
      Effect.gen(function* () {
        const { createListChannelTargetsTool } = yield* Effect.promise(() => import("./list-channel-targets"));
        const execute = executeOf(createListChannelTargetsTool(createToolContext(harness.runtime)));
        const result = yield* Effect.promise(() => execute({ platform: "discord" }));
        const events = yield* Effect.promise(() => harness.run(listEvents("profile-1")));
        expect(calls.list).toEqual([{ profileId: "profile-1", platform: "discord" }]);
        expect(result).toMatchObject({ count: 1, items: [target] });
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({
          type: "tool.list_channel_targets",
          payload: { conversationId: "conversation-1", turnId: "turn-1", platform: "discord", count: 1 },
        });
      })
    );
  });

  it.effect("send_channel_message delegates delivery and appends an event", () => {
    const calls = { list: [] as Array<{ profileId: string; platform?: string }>, send: [] as Array<{ profileId: string; payload: SendChannelMessageInput }> };
    return withDatabaseRuntime(makeMessagingLayer(calls), (harness) =>
      Effect.gen(function* () {
        const { createSendChannelMessageTool } = yield* Effect.promise(() => import("./send-channel-message"));
        const execute = executeOf(createSendChannelMessageTool(createToolContext(harness.runtime)));
        const result = yield* Effect.promise(() =>
          execute({ platform: "discord", targetAlias: "friends_room", message: { type: "text", text: "top stories ready" } })
        );
        const events = yield* Effect.promise(() => harness.run(listEvents("profile-1")));
        expect(calls.send).toHaveLength(1);
        expect(calls.send[0]?.profileId).toBe("profile-1");
        expect(calls.send[0]?.payload).toMatchObject({
          platform: "discord",
          targetAlias: "friends_room",
          message: { type: "text", text: "top stories ready" },
        });
        expect(result).toMatchObject({ delivered: true, target: { targetAlias: "friends_room" } });
        expect(events[0]?.type).toBe("tool.send_channel_message");
      })
    );
  });

  it.effect("send_channel_message can omit platform and target identifiers when runtime can resolve them", () => {
    const calls = { list: [] as Array<{ profileId: string; platform?: string }>, send: [] as Array<{ profileId: string; payload: SendChannelMessageInput }> };
    return withDatabaseRuntime(makeMessagingLayer(calls), (harness) =>
      Effect.gen(function* () {
        const { createSendChannelMessageTool } = yield* Effect.promise(() => import("./send-channel-message"));
        const execute = executeOf(createSendChannelMessageTool(createToolContext(harness.runtime)));
        yield* Effect.promise(() => execute({ message: { type: "text", text: "top stories ready" } }));
        expect(calls.send).toHaveLength(1);
        expect(calls.send[0]?.payload).toEqual({ message: { type: "text", text: "top stories ready" } });
      })
    );
  });
});
