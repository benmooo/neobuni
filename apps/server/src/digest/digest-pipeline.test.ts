import { describe, expect, it } from "@effect/vitest";
import { createConversation, createMessage, getConversation, getDigestAnchor, listMemories } from "@neobuni/db";
import { Effect } from "effect";

import { recallMemories } from "../memory/temporal-memory-store";
import { makeProviderServiceLayer, withDatabaseRuntime } from "../tools/test-support";
import { runManualDigest } from "./digest-pipeline";

const config = { apiKey: "sk-test", model: "test-model" };
const vector = Array.from({ length: 1024 }, (_, index) => (index === 0 ? 1 : 0));

describe("runManualDigest", () => {
  it.effect("extracts, embeds, projects, and anchors new memories", () => {
    const layer = makeProviderServiceLayer({
      createEmbedding: () => Effect.succeed(vector),
      createChatCompletion: () =>
        Effect.succeed(JSON.stringify([{ content: "Prefers dark mode", type: "preference", keywords: ["dark mode"], importance: 0.8, unresolved: false }])),
    });
    return withDatabaseRuntime(layer, (harness) =>
      Effect.gen(function* () {
        const conversation = yield* Effect.promise(() => harness.run(createConversation("profile-1", { title: "Chat", modelKey: "default" })));
        const stored = yield* Effect.promise(() => harness.run(getConversation(conversation.id, { includeHidden: true })));
        expect(stored).not.toBeNull();
        yield* Effect.promise(() =>
          harness.run(
            Effect.gen(function* () {
              yield* createMessage(conversation.id, { role: "user", kind: "text", content: "I prefer dark mode", metadata: {} });
              yield* createMessage(conversation.id, { role: "assistant", kind: "text", content: "Noted", metadata: {} });
            })
          )
        );
        const result = yield* Effect.promise(() => harness.run(runManualDigest("profile-1", conversation.id, config, config)));
        const memories = yield* Effect.promise(() => harness.run(listMemories("profile-1")));
        const anchor = yield* Effect.promise(() => harness.run(getDigestAnchor("profile-1", conversation.id)));
        const recalled = yield* Effect.promise(() =>
          harness.run(recallMemories({ profileId: "profile-1", query: "theme preference", queryKeywords: ["dark mode"], embeddingConfig: config }))
        );
        const again = yield* Effect.promise(() => harness.run(runManualDigest("profile-1", conversation.id, config, config)));

        expect(result).toEqual({ memoriesCreated: 1, messagesProcessed: 2 });
        expect(memories[0]).toMatchObject({ content: "Prefers dark mode", type: "preference", keywords: ["dark mode"] });
        expect(anchor?.lastMessageTs).toBeTruthy();
        expect(recalled.map((memory) => memory.id)).toContain(memories[0]?.id);
        expect(again).toEqual({ memoriesCreated: 0, messagesProcessed: 0 });
      })
    );
  });
});
