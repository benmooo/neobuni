import * as memory from "../cognition-layer/memory";
import * as shared from "./memory-tool-shared";
import * as k from "./schema-kit";
export const updateMemoryInputSchema = k.refined(
  {
    content: k.opt(shared.chatMemoryDraftSchema.fields.content),
    type: k.opt(shared.chatMemoryDraftSchema.fields.type),
    keywords: shared.chatMemoryDraftSchema.fields.keywords,
    importance: shared.chatMemoryDraftSchema.fields.importance,
    unresolved: shared.chatMemoryDraftSchema.fields.unresolved,
    memoryId: k.t(),
    status: k.opt(memory.memoryStatusSchema),
  },
  (value) =>
    value.content !== undefined ||
    value.type !== undefined ||
    value.keywords !== undefined ||
    value.importance !== undefined ||
    value.unresolved !== undefined ||
    value.status !== undefined,
  "update_memory requires at least one field to change."
);
export const updateMemoryDef = k.tool({
  name: "update_memory",
  description: "Update an existing durable memory when the user corrects, clarifies, or changes previously stored context.",
  inputSchema: updateMemoryInputSchema,
  outputSchema: k.struct({
    updated: k.bool,
    memory: k.nul(memory.memorySchema),
    conflict: k.optNul(shared.memoryConflictSchema),
    note: k.opt(k.str),
  }),
});
