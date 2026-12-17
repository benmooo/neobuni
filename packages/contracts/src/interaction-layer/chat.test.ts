import { describe, expect, test } from "@effect/vitest";
import { Schema } from "effect";

import { chatForwardedPropsSchema } from "./chat";

describe("chatForwardedPropsSchema", () => {
  test("accepts AG-UI forwarded props used by the chat runtime", () => {
    const parsed = Schema.decodeUnknownSync(chatForwardedPropsSchema)({
      conversationId: "conversation-1",
      timezone: "Asia/Shanghai",
      featureFlag: "ag-ui",
    });

    expect(parsed.conversationId).toBe("conversation-1");
    expect(parsed.timezone).toBe("Asia/Shanghai");
    expect(parsed.featureFlag).toBe("ag-ui");
  });
});
