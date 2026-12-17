import { describe, expect, it } from "@effect/vitest";

import { stripUnsupportedDeepSeekToolFields } from "./deepseek-anthropic-adapter";

describe("stripUnsupportedDeepSeekToolFields", () => {
  it("removes custom tool type for DeepSeek Anthropic compatibility", () => {
    expect(
      stripUnsupportedDeepSeekToolFields({
        tools: [
          {
            name: "recall_memory",
            type: "custom",
            description: "Recall memory",
            input_schema: { type: "object", properties: {} },
          },
        ],
      })
    ).toEqual({
      tools: [
        {
          name: "recall_memory",
          description: "Recall memory",
          input_schema: { type: "object", properties: {} },
        },
      ],
    });
  });

  it("preserves non-custom tools", () => {
    const tools = [{ name: "web_search", type: "web_search_20250305" }];
    expect(stripUnsupportedDeepSeekToolFields({ tools })).toEqual({ tools });
  });
});
