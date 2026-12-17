import { Effect, Stream } from "effect";

import { createChatTurnStream } from "./create-chat-turn-stream";
import { getSurfacePolicy } from "./surface-policy";

interface RunExternalMessageTurnInput {
  clientTimezone?: string | null;
  conversationId: string;
  externalThreadId: string;
  latestUserText: string;
  platform: "discord" | "telegram";
  profileId: string;
}

interface RunExternalMessageTurnDeps {
  createChatTurnStream: typeof createChatTurnStream;
}

const defaultDeps: RunExternalMessageTurnDeps = { createChatTurnStream };

const runExternalMessageTurn = Effect.fn("runExternalMessageTurn")(function* (
  input: RunExternalMessageTurnInput,
  deps: RunExternalMessageTurnDeps = defaultDeps
) {
  const stream = yield* deps.createChatTurnStream({
    profileId: input.profileId,
    conversationId: input.conversationId,
    threadId: input.externalThreadId,
    abortController: new AbortController(),
    clientTimezone: input.clientTimezone ?? null,
    latestUserText: input.latestUserText,
    clientTools: [],
    surfacePolicy: getSurfacePolicy("chat_public_safe"),
  });
  let assistantText = "";
  yield* Stream.fromAsyncIterable(stream, (cause) => cause).pipe(
    Stream.runForEach((chunk) =>
      Effect.sync(() => {
        if (chunk.type === "TEXT_MESSAGE_CONTENT" && chunk.delta) {
          assistantText += chunk.delta;
        }
      })
    )
  );
  return { assistantText: assistantText.trim() };
});

export type { RunExternalMessageTurnInput };
export { runExternalMessageTurn };
