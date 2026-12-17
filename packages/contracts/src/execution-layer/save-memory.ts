import * as memory from "../cognition-layer/memory";
import * as shared from "./memory-tool-shared";
import * as k from "./schema-kit";
export const saveMemoryInputSchema = shared.chatMemoryDraftSchema;
export const saveMemoryDef = k.tool({
  name: "save_memory",
  description:
    "Save a durable personal memory for the user. Use this only for stable facts, preferences, commitments, or notable events worth recalling later.",
  inputSchema: saveMemoryInputSchema,
  outputSchema: k.struct({
    saved: k.bool,
    memory: k.nul(memory.memorySchema),
    duplicateOfMemoryId: k.opt(k.str),
    conflict: k.optNul(shared.memoryConflictSchema),
    note: k.opt(k.str),
  }),
});
