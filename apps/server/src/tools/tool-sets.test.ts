import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";

import { defaultMaterializedToolAllowlist, executionToolNames, scheduleMutationToolNames } from "./execution-tool-names";
import { createToolContext, makeRuntime } from "./test-support";
import { createChatToolSet, createExecutionTools } from "./tool-sets";

const names = (tools: Array<{ name: string }>) => tools.map((tool) => tool.name);
const context = () => createToolContext(makeRuntime(Layer.empty).runtime);

describe("createExecutionTools", () => {
  it.effect("registers the expected execution tools and dropped reflection tools", () =>
    Effect.sync(() => {
      const toolNames = names(createExecutionTools(context()));
      for (const name of [
        "now",
        "resolve_news_source",
        "fetch_page",
        "extract_page",
        "save_page_to_knowledge",
        "search_web",
        "summarize_page",
        "search_knowledge",
        "list_knowledge",
        "list_channel_targets",
        "send_channel_message",
      ]) {
        expect(toolNames).toContain(name);
      }
      for (const dropped of [
        "get_github_trending_repos",
        "resolve_datetime",
        "open_settings",
        "create_reflection_report",
        "get_reflection_report",
        "list_reflection_reports",
        "update_reflection_report",
        "delete_reflection_report",
        "resolve_reflection_report",
        "rebuild_reflection_report",
        "compare_reflection_reports",
        "inspect_reflection_report_input",
      ]) {
        expect(toolNames).not.toContain(dropped);
      }
      expect([...toolNames].sort()).toEqual([...executionToolNames].sort());
    })
  );
});

describe("createChatToolSet", () => {
  it.effect("does not register deprecated open_settings client tools", () =>
    Effect.sync(() => {
      expect(names(createChatToolSet(context()))).not.toContain("open_settings");
    })
  );
});

describe("defaultMaterializedToolAllowlist", () => {
  it.effect("removes schedule mutation tools while keeping normal execution tools", () =>
    Effect.sync(() => {
      expect(defaultMaterializedToolAllowlist).toContain("send_feishu_message");
      expect(defaultMaterializedToolAllowlist).toContain("send_chat_message");
      for (const toolName of scheduleMutationToolNames) {
        expect(defaultMaterializedToolAllowlist).not.toContain(toolName);
      }
    })
  );
});
