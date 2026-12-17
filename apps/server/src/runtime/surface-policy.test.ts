import { describe, expect, test } from "@effect/vitest";

import { applyMemoryPolicy, filterToolNamesForSurfacePolicy, getSurfacePolicy } from "./surface-policy";

const sorted = (value: string[] | null) => (value ? [...value].sort() : value);
const researchTools =
  "get_news_brief get_news_headlines list_channel_targets list_news_briefs list_news_sources now fetch_page extract_page resolve_news_source search_news_sources search_web send_channel_message summarize_page".split(
    " "
  );
const chatTools = `create_schedule create_reminder delete_schedule ${researchTools.join(" ")} get_schedule list_schedules update_schedule`.split(" ");

describe("surface-policy", () => {
  test("returns a public-safe group policy with no memory access", () => {
    const policy = getSurfacePolicy("chat_public_safe");
    expect(policy.allowMemoryRecall).toBe(false);
    expect(policy.allowMemoryWrite).toBe(false);
    expect(policy.responseVisibility).toBe("group");
  });

  test("uses an explicit group-safe allowlist for chat_public_safe", () => {
    expect(sorted(getSurfacePolicy("chat_public_safe").toolAllowlist)).toEqual(sorted(chatTools));
  });

  test("uses a research-and-delivery allowlist for task_run_public_safe", () => {
    expect(sorted(getSurfacePolicy("task_run_public_safe").toolAllowlist)).toEqual(sorted(researchTools));
  });

  test("filters schedule mutations out of public-safe task runs", () => {
    expect(filterToolNamesForSurfacePolicy(["create_schedule", "search_web", "send_channel_message"], getSurfacePolicy("task_run_public_safe"))).toEqual([
      "search_web",
      "send_channel_message",
    ]);
  });

  test("drops memory slices for public-safe surfaces", () => {
    expect(
      applyMemoryPolicy({
        policy: getSurfacePolicy("chat_public_safe"),
        unresolvedSlices: [{ id: "u1" }],
        recentSlices: [{ id: "r1" }],
      })
    ).toEqual({ unresolvedSlices: [], recentSlices: [] });
  });
});
