import { describe, expect, test } from "@effect/vitest";
import { Schema } from "effect";

import { runtimeSurfaceSchema, surfacePolicySchema } from "./surface";

describe("runtime surface contracts", () => {
  test("parses the public-safe surface policy", () => {
    const parsed = Schema.decodeUnknownSync(surfacePolicySchema)({
      surface: "chat_public_safe",
      allowMemoryRecall: false,
      allowMemoryWrite: false,
      allowAutobiographicalContext: false,
      allowScheduleMutation: true,
      toolAllowlist: ["search_web", "send_channel_message"],
      responseVisibility: "group",
    });

    expect(parsed.surface).toBe("chat_public_safe");
    expect(parsed.responseVisibility).toBe("group");
  });

  test("rejects unknown runtime surfaces", () => {
    expect(() => Schema.decodeUnknownSync(runtimeSurfaceSchema)("discord_unsafe")).toThrow();
  });
});
