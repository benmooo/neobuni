import * as memory from "../cognition-layer/memory";
import * as shared from "./memory-tool-shared";
import * as k from "./schema-kit";
export const resolveMemoryConflictInputSchema = k.struct({
  conflictId: k.t(),
  action: shared.memoryConflictResolutionActionSchema,
  content: k.opt(k.t(4000)),
  keywords: k.opt(k.list(k.t(), { max: 10 })),
  importance: k.opt(k.num(0, 1)),
  unresolved: k.opt(k.bool),
});
export const resolveMemoryConflictDef = k.tool({
  name: "resolve_memory_conflict",
  description: "Resolve a previously detected memory conflict after the user clarifies whether to keep, replace, merge, or split the memories.",
  inputSchema: resolveMemoryConflictInputSchema,
  outputSchema: k.struct({
    resolved: k.bool,
    action: shared.memoryConflictResolutionActionSchema,
    conflict: shared.memoryConflictSchema,
    memory: k.nul(memory.memorySchema),
    archivedMemoryIds: k.list(k.str),
    note: k.opt(k.str),
  }),
});
