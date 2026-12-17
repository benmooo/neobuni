import { type DefaultMessageMetadataByModality, EventType, normalizeSystemPrompts, type StreamChunk, type TextAdapter, type TextOptions } from "@tanstack/ai";

const createId = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const createMockTextAdapter = (): TextAdapter<
  "buni-mock",
  Record<string, never>,
  readonly ["text", "image", "audio", "video", "document"],
  DefaultMessageMetadataByModality
> => {
  const buildReply = async (options: TextOptions<Record<string, never>>) => {
    const { buildMockAssistantReply, getLatestUserText } = await import("@neobuni/core");
    return buildMockAssistantReply({
      systemPrompt: normalizeSystemPrompts(options.systemPrompts)
        .map((prompt) => prompt.content)
        .join("\n\n"),
      lastUserMessage: getLatestUserText(options.messages),
    });
  };

  const chatStream = async function* (options: TextOptions<Record<string, never>>): AsyncIterable<StreamChunk> {
    const runId = options.runId ?? createId("run");
    const threadId = options.threadId ?? runId;
    const messageId = createId("msg");
    const content = await buildReply(options);
    const timestamp = Date.now();
    yield {
      type: EventType.RUN_STARTED,
      runId,
      threadId,
      ...(options.parentRunId ? { parentRunId: options.parentRunId } : {}),
      timestamp,
    };
    yield {
      type: EventType.TEXT_MESSAGE_START,
      messageId,
      role: "assistant",
      timestamp,
    };
    for (const delta of content.split(/(\s+)/).filter(Boolean)) {
      yield {
        type: EventType.TEXT_MESSAGE_CONTENT,
        messageId,
        delta,
        timestamp,
      };
    }
    yield { type: EventType.TEXT_MESSAGE_END, messageId, timestamp };
    yield { type: EventType.RUN_FINISHED, runId, threadId, timestamp };
  };

  return {
    kind: "text",
    name: "buni-mock",
    model: "buni-mock",
    "~types": {
      providerOptions: {},
      inputModalities: ["text", "image", "audio", "video", "document"],
      messageMetadataByModality: {
        text: undefined,
        image: undefined,
        audio: undefined,
        video: undefined,
        document: undefined,
      },
      toolCapabilities: [],
      toolCallMetadata: undefined as unknown,
      systemPromptMetadata: undefined as never,
    },
    chatStream,
    structuredOutput: async (options: { chatOptions: TextOptions<Record<string, never>> }) => {
      const rawText = JSON.stringify({
        reply: await buildReply(options.chatOptions),
      });
      return { data: JSON.parse(rawText), rawText };
    },
  };
};

export { createMockTextAdapter };
