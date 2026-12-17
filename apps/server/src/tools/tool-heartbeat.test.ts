import { describe, expect, it, vi } from "@effect/vitest";
import { Effect } from "effect";

import { runWithToolHeartbeat } from "./tool-heartbeat";

describe("runWithToolHeartbeat", () => {
  it.effect("emits started, heartbeat, and completed events around a long task", () =>
    Effect.promise(async () => {
      vi.useFakeTimers();
      try {
        const events: Array<{ name: string; value: Record<string, unknown> }> = [];
        let resolveTask: ((value: string) => void) | undefined;
        const resultPromise = runWithToolHeartbeat(
          { emitCustomEvent: (name, value) => events.push({ name, value }) },
          { eventName: "tool.test.progress", intervalMs: 10, payload: { tool: "test_tool" } },
          () =>
            new Promise<string>((resolve) => {
              resolveTask = resolve;
            })
        );
        await vi.advanceTimersByTimeAsync(10);
        resolveTask?.("ok");
        expect(await resultPromise).toBe("ok");
        expect(events[0]).toEqual({ name: "tool.test.progress", value: { phase: "started", tool: "test_tool" } });
        expect(events.some((event) => event.value.phase === "heartbeat")).toBe(true);
        expect(events.at(-1)).toEqual({ name: "tool.test.progress", value: { phase: "completed", tool: "test_tool" } });
      } finally {
        vi.useRealTimers();
      }
    })
  );
});
