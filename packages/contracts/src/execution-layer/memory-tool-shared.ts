import * as memory from "../cognition-layer/memory";
import * as k from "./schema-kit";

const draftFields = {
  content: k.t(4000),
  type: memory.memoryTypeSchema,
  keywords: k.opt(k.list(k.t(), { max: 10 })),
  importance: k.opt(k.num(0, 1)),
  unresolved: k.opt(k.bool),
};
export const chatMemoryDraftSchema = k.struct(draftFields);
export const memoryConflictKindSchema = k.csv("semantic_overlap,task_overlap");
export const memoryConflictStatusSchema = k.csv("open,resolved,cancelled");
export const memoryConflictOperationSchema = k.csv("save,update");
export const memoryConflictResolutionActionSchema = k.csv("keep_existing,replace_existing,create_separate_memory,merge_memories,cancel");
export const resolvedChatMemoryDraftSchema = k.struct({
  ...draftFields,
  keywords: k.list(k.t()),
  importance: k.num(0, 1),
  unresolved: k.bool,
  status: memory.memoryStatusSchema,
});
export const memoryConflictSchema = k.struct({
  id: k.str,
  status: memoryConflictStatusSchema,
  operation: memoryConflictOperationSchema,
  kind: memoryConflictKindSchema,
  reason: k.str,
  existingMemory: memory.memorySchema,
  subjectMemory: k.nul(memory.memorySchema),
  proposedMemory: resolvedChatMemoryDraftSchema,
  createdAt: k.iso,
  resolvedAt: k.nul(k.iso),
});
