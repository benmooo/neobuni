import { describe, expect, it } from "@effect/vitest";
import { createConversation, listEvents } from "@neobuni/db";
import { Effect } from "effect";

import { createToolContext, executeOf, makeProviderServiceLayer, withDatabaseRuntime } from "./test-support";

describe("memory tools", () => {
  it.effect("saves memories, detects duplicates, updates, and completes tasks", () =>
    withDatabaseRuntime(makeProviderServiceLayer(), (harness) =>
      Effect.gen(function* () {
        const conversation = yield* Effect.promise(() => harness.run(createConversation("profile-1", { title: "Chat", modelKey: "default" })));
        const context = createToolContext(harness.runtime, { conversationId: conversation.id });
        const { createSaveMemoryTool } = yield* Effect.promise(() => import("./save-memory"));
        const save = executeOf(createSaveMemoryTool(context));
        const saved = yield* Effect.promise(() => save({ content: "Prefers dark mode", type: "preference" }));
        expect(saved).toMatchObject({ saved: true, memory: { content: "Prefers dark mode", type: "preference" } });
        const duplicate = yield* Effect.promise(() => save({ content: "Prefers dark mode", type: "preference" }));
        expect(duplicate).toMatchObject({
          saved: false,
          duplicateOfMemoryId: saved.memory?.id,
          conflict: null,
          note: "A matching active memory already exists.",
        });
        const { createUpdateMemoryTool } = yield* Effect.promise(() => import("./update-memory"));
        const update = executeOf(createUpdateMemoryTool(context));
        const updated = yield* Effect.promise(() => update({ memoryId: saved.memory?.id ?? "", content: "Prefers dark mode in editors" }));
        expect(updated).toMatchObject({ updated: true, memory: { content: "Prefers dark mode in editors" } });
        const task = yield* Effect.promise(() => save({ content: "Send the report", type: "task" }));
        expect(task.memory?.unresolved).toBe(true);
        const { createMarkTaskDoneTool } = yield* Effect.promise(() => import("./mark-task-done"));
        const markDone = executeOf(createMarkTaskDoneTool(context));
        const done = yield* Effect.promise(() => markDone({ memoryId: task.memory?.id ?? "", resolutionNote: "Sent" }));
        expect(done).toMatchObject({ completed: true, task: { status: "done", unresolved: false }, note: "Sent" });
        const events = yield* Effect.promise(() => harness.run(listEvents("profile-1")));
        expect(events.map((event) => event.type)).toEqual(expect.arrayContaining(["tool.save_memory", "tool.update_memory", "tool.mark_task_done"]));
      })
    )
  );
});
