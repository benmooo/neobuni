import type { AnyTextAdapter } from "@tanstack/ai";
import { createAnthropicChat } from "@tanstack/ai-anthropic";

interface DeepSeekAnthropicConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
}

interface AnthropicRequestParams {
  tools?: Record<string, unknown>[];
}

type AnthropicAdapterWithInternals = AnyTextAdapter & {
  mapCommonOptionsToAnthropic?: (options: unknown) => AnthropicRequestParams;
};

const stripUnsupportedDeepSeekToolFields = ({ tools, ...requestParams }: AnthropicRequestParams): AnthropicRequestParams =>
  tools
    ? {
        ...requestParams,
        tools: tools.map(({ type, ...tool }) => (type === "custom" ? tool : { ...tool, type })),
      }
    : requestParams;

const createDeepSeekAnthropicAdapter = (config: DeepSeekAnthropicConfig): AnyTextAdapter => {
  const adapter = createAnthropicChat(
    config.model as never,
    config.apiKey,
    config.baseUrl ? { baseURL: config.baseUrl } : undefined
  ) as unknown as AnthropicAdapterWithInternals;
  const original = adapter.mapCommonOptionsToAnthropic?.bind(adapter);
  if (original) {
    adapter.mapCommonOptionsToAnthropic = (options) => stripUnsupportedDeepSeekToolFields(original(options));
  }
  return adapter;
};

export { createDeepSeekAnthropicAdapter, stripUnsupportedDeepSeekToolFields };
