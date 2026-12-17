import { describe, expect, it } from "@effect/vitest";
import { toolDefinition } from "@tanstack/ai";
import { fakeText } from "@tanstack/ai/testing";
import { Effect, Layer } from "effect";

import { EffectRunner } from "../effect/runner";
import { ProviderService } from "../providers/ProviderService";
import { runAgentTurn } from "./run-agent-turn";
import type { RuntimeObserver } from "./runtime-observer";

const testRuntime = {
  runPromise: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.runPromise(effect as Effect.Effect<A, E, never>),
};

const noop = () => Effect.void;
const observer: RuntimeObserver = {
  turnId: "turn-1",
  startSpan: () => Effect.succeed({ id: "span-1" }),
  completeSpan: noop,
  failSpan: noop,
  skipStage: noop,
  stage: noop,
  updateSummary: () => undefined,
  recordPreRecall: () => undefined,
  recordToolCall: () => undefined,
  setRequestMessageId: noop,
  setResponseMessageId: noop,
  completeTurn: noop,
  abortTurn: noop,
  failTurn: noop,
};

const providerConfig = {
  provider: "mock" as const,
  protocol: "mock" as const,
  model: "mock",
  apiKey: "",
  baseUrl: "",
  enabled: true,
};

const layerWith = (adapter: ReturnType<typeof fakeText>) =>
  Layer.mergeAll(
    EffectRunner.layerFrom(testRuntime),
    Layer.succeed(
      ProviderService,
      ProviderService.of({
        createEmbedding: () => Effect.die("unused"),
        createChatCompletion: () => Effect.die("unused"),
        listOpenCodeModels: () => Effect.succeed([]),
        createTextAdapter: () => Effect.succeed(adapter as never),
      })
    )
  );

const input = (overrides: Partial<Parameters<typeof runAgentTurn>[0]> = {}) => ({
  observer,
  abortController: new AbortController(),
  providerConfig,
  conversationId: "conversation-1",
  threadId: "thread-1",
  promptPacket: {
    systemPrompt: "You are Buni.",
    sections: [],
    compiledExpression: null,
  },
  persistedMessages: [{ id: "message-1", role: "user" as const, content: "say hello" }],
  tools: [],
  providerRequestInput: { providerKey: "mock" },
  initialPersistedMessageCount: 1,
  ...overrides,
});

describe("runAgentTurn", () => {
  it.effect("streams provider chunks through the callback and returns aggregated text", () => {
    const adapter = fakeText();
    adapter.setResponses([{ text: "hello world" }]);
    const deltas: string[] = [];
    return Effect.gen(function* () {
      const result = yield* runAgentTurn(
        input({
          onChunk: (chunk) =>
            Effect.sync(() => {
              if (chunk.type === "TEXT_MESSAGE_CONTENT" && chunk.delta) {
                deltas.push(chunk.delta);
              }
            }),
        })
      );
      expect(deltas.join("")).toBe("hello world");
      expect(result.assistantText).toBe("hello world");
      expect(result.providerTurnResolution).toEqual({
        status: "completed",
        providerOutcome: "text",
      });
      expect(result.transcript?.ui.messages).toEqual([
        {
          role: "assistant",
          parts: [{ type: "text", content: "hello world" }],
        },
      ]);
    }).pipe(Effect.provide(layerWith(adapter)));
  });

  it.effect("returns non-success provider resolutions without converting them into throws", () => {
    const adapter = fakeText();
    adapter.setResponses([{}]);
    return Effect.gen(function* () {
      const result = yield* runAgentTurn(input({ conversationId: null, threadId: "thread-2" }));
      expect(result.providerTurnResolution).toMatchObject({
        status: "failed",
        providerOutcome: "empty",
        errorCode: "empty_provider_response",
      });
      expect(result.assistantText).toBe("");
    }).pipe(Effect.provide(layerWith(adapter)));
  });

  it.effect("includes the final assistant text in persisted transcript after tool execution", () => {
    const finalAssistantText = "Mat，已发送到飞书目标 hermes0：hello。";
    const adapter = fakeText();
    adapter.setResponses([
      {
        toolCalls: [
          {
            name: "send_feishu_message",
            input: { targetAlias: "hermes0", message: "hello" },
          },
        ],
      },
      { text: finalAssistantText },
    ]);
    const sendTool = toolDefinition({
      name: "send_feishu_message",
      description: "Send a Feishu message",
      inputSchema: {
        type: "object",
        properties: {
          targetAlias: { type: "string" },
          message: { type: "string" },
        },
        required: ["targetAlias", "message"],
      },
    }).server(async () => ({
      delivered: true,
      target: { alias: "hermes0" },
      preview: "hello",
    }));
    return Effect.gen(function* () {
      const result = yield* runAgentTurn(input({ tools: [sendTool] }));
      expect(result.assistantText).toBe(finalAssistantText);
      expect(result.transcript?.ui.messages.at(-1)).toEqual({
        role: "assistant",
        parts: [{ type: "text", content: finalAssistantText }],
      });
    }).pipe(Effect.provide(layerWith(adapter)));
  });
});
