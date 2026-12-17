import { expect, layer } from "@effect/vitest";
import { Effect } from "effect";

import { resetTables, seedTestConversation, seedTestMessage, seedTestProfile, testDatabaseLayer } from "../testing/test-database";
import { listMessages } from "./messages";

const reset = () => resetTables("messages", "runtime_turns", "conversations", "profiles", "`user`");

const seed = () =>
  Effect.gen(function* () {
    yield* seedTestProfile({
      userName: "Messages Test User",
      email: "messages-test@example.com",
      profileName: "Messages Test Profile",
    });
    yield* seedTestConversation({ title: "Test Conversation", modelKey: "gpt-5" });
  });

layer(testDatabaseLayer("messages"))("messages repo", (it) => {
  it.effect("lists conversation messages with plain sqlite-compatible queries", () =>
    Effect.gen(function* () {
      yield* reset();
      yield* seed();
      yield* seedTestMessage({
        id: "message-1",
        content: "hello",
        metadata: { source: "manual" },
      });
      yield* seedTestMessage({
        id: "message-2",
        role: "assistant",
        kind: "generated",
        content: "world",
        metadata: { source: "assistant" },
        createdAt: "2026-05-01T00:01:00.000Z",
      });
      const messages = yield* listMessages("conversation-1");
      expect(messages).toHaveLength(2);
      expect(messages.map((message) => message.id)).toEqual(["message-1", "message-2"]);
      expect(messages[0]?.metadata).toEqual({ source: "manual" });
      expect(messages[1]?.content).toBe("world");
    })
  );
});
