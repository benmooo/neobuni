import { describe, expect, it } from "@effect/vitest";
import { Database } from "@neobuni/db";
import type { StreamChunk } from "@tanstack/ai";
import { Effect, Layer } from "effect";

import { EffectRunner } from "../effect/runner";
import { ProviderService } from "../providers/ProviderService";
import { runExternalMessageTurn } from "./run-external-message-turn";

const testRuntime = {
  runPromise: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.runPromise(effect as Effect.Effect<A, E, never>),
};

const layer = Layer.mergeAll(
  Layer.succeed(Database, Database.of({} as never)),
  Layer.succeed(EffectRunner, EffectRunner.of(testRuntime)),
  Layer.succeed(
    ProviderService,
    ProviderService.of({
      createEmbedding: () => Effect.die("unused"),
      createChatCompletion: () => Effect.die("unused"),
      listOpenCodeModels: () => Effect.succeed([]),
      createTextAdapter: () => Effect.die("unused"),
    })
  )
);

describe("runExternalMessageTurn", () => {
  it.effect("consumes the chat stream with a chat_public_safe surface policy", () =>
    Effect.gen(function* () {
      const captured: unknown[] = [];
      const result = yield* runExternalMessageTurn(
        {
          profileId: "profile-1",
          conversationId: "conversation-1",
          latestUserText: "整理今天 AI 热点",
          platform: "discord",
          externalThreadId: "interaction-1",
        },
        {
          createChatTurnStream: (input) =>
            Effect.sync(() => {
              captured.push(input);
              return (async function* (): AsyncGenerator<StreamChunk> {
                yield {
                  type: "TEXT_MESSAGE_CONTENT",
                  delta: "今天的 AI 热点如下",
                } as StreamChunk;
              })();
            }),
        }
      );

      expect(captured).toHaveLength(1);
      expect(captured[0]).toMatchObject({
        profileId: "profile-1",
        conversationId: "conversation-1",
        threadId: "interaction-1",
        latestUserText: "整理今天 AI 热点",
        clientTools: [],
        surfacePolicy: { surface: "chat_public_safe" },
      });
      expect(result.assistantText).toBe("今天的 AI 热点如下");
    }).pipe(Effect.provide(layer))
  );
});
