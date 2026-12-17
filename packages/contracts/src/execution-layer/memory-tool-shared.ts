import { Schema } from "effect";
import * as memory from "../cognition-layer/memory";
import { isoDateTimeSchema } from "../platform/common/base";

const draftFields = {
  content: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(4000)),
  type: memory.memoryTypeSchema,
  keywords: Schema.optional(Schema.mutable(Schema.Array(Schema.Trim.check(Schema.isMinLength(1)))).check(Schema.isMaxLength(10))),
  importance: Schema.optional(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1))),
  unresolved: Schema.optional(Schema.Boolean),
};
export const chatMemoryDraftSchema = Schema.Struct(draftFields);
export const memoryConflictKindSchema = Schema.Literals(["semantic_overlap", "task_overlap"]);
export const memoryConflictStatusSchema = Schema.Literals(["open", "resolved", "cancelled"]);
export const memoryConflictOperationSchema = Schema.Literals(["save", "update"]);
export const memoryConflictResolutionActionSchema = Schema.Literals([
  "keep_existing",
  "replace_existing",
  "create_separate_memory",
  "merge_memories",
  "cancel",
]);
export const resolvedChatMemoryDraftSchema = Schema.Struct({
  ...draftFields,
  keywords: Schema.mutable(Schema.Array(Schema.Trim.check(Schema.isMinLength(1)))),
  importance: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  unresolved: Schema.Boolean,
  status: memory.memoryStatusSchema,
});
export const memoryConflictSchema = Schema.Struct({
  id: Schema.String,
  status: memoryConflictStatusSchema,
  operation: memoryConflictOperationSchema,
  kind: memoryConflictKindSchema,
  reason: Schema.String,
  existingMemory: memory.memorySchema,
  subjectMemory: Schema.NullOr(memory.memorySchema),
  proposedMemory: resolvedChatMemoryDraftSchema,
  createdAt: isoDateTimeSchema,
  resolvedAt: Schema.NullOr(isoDateTimeSchema),
});
