import { type RendererState, rendererStateSchema, type UiRenderSpec } from "@neobuni/contracts";
import type { UIMessage } from "@tanstack/ai-react";
import { Result, Schema } from "effect";

const getMessageMetadata = (message: UIMessage): Record<string, unknown> => {
  const metadata = message.metadata;
  return typeof metadata === "object" && metadata !== null && !Array.isArray(metadata) ? metadata : {};
};

const getMessageRendererState = (message: UIMessage): RendererState | null => {
  const metadata = getMessageMetadata(message);
  const result = Schema.decodeUnknownResult(rendererStateSchema)(metadata.render);
  return Result.isSuccess(result) ? result.success : null;
};

const getMessageUiRenderSpec = (message: UIMessage): UiRenderSpec | null => getMessageRendererState(message)?.ui ?? null;

const getLatestAssistantUiRenderSpec = (messages: UIMessage[]): UiRenderSpec | null => {
  const latestAssistantMessage = [...messages].reverse().find((message) => message.role === "assistant" && getMessageUiRenderSpec(message) !== null);

  return latestAssistantMessage ? getMessageUiRenderSpec(latestAssistantMessage) : null;
};

export { getLatestAssistantUiRenderSpec, getMessageRendererState, getMessageUiRenderSpec };
