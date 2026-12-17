import type { RendererState } from "@neobuni/contracts";
import { createMessage } from "@neobuni/db";
import { Effect } from "effect";

const persistUserTurnMessage = Effect.fn("persistUserTurnMessage")(function* (input: { conversationId: string; turnId: string; latestUserText: string }) {
  return yield* createMessage(input.conversationId, {
    turnId: input.turnId,
    role: "user",
    kind: "text",
    content: input.latestUserText,
    metadata: { source: "server_chat_stream" },
  });
});

const persistAssistantTurnMessage = Effect.fn("persistAssistantTurnMessage")(function* (input: {
  conversationId: string;
  turnId: string;
  assistantText: string;
  rendererState: RendererState;
  metadata?: Record<string, unknown>;
}) {
  return yield* createMessage(input.conversationId, {
    turnId: input.turnId,
    role: "assistant",
    kind: "generated",
    content: input.assistantText,
    metadata: {
      source: "server_chat_stream",
      render: input.rendererState,
      ...input.metadata,
    },
  });
});

export { persistAssistantTurnMessage, persistUserTurnMessage };
