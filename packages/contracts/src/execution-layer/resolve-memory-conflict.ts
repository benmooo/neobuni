import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";
import * as memory from "../cognition-layer/memory";
import * as shared from "./memory-tool-shared";

export const resolveMemoryConflictInputSchema = Schema.Struct({
  conflictId: Schema.Trim.check(Schema.isMinLength(1)),
  action: shared.memoryConflictResolutionActionSchema,
  content: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(4000))),
  keywords: Schema.optional(Schema.Array(Schema.Trim.check(Schema.isMinLength(1))).check(Schema.isMaxLength(10))),
  importance: Schema.optional(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1))),
  unresolved: Schema.optional(Schema.Boolean),
});
export const resolveMemoryConflictDef = toolDefinition({
  name: "resolve_memory_conflict",
  description: "Resolve a previously detected memory conflict after the user clarifies whether to keep, replace, merge, or split the memories.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(resolveMemoryConflictInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(
    Schema.toStandardSchemaV1(
      Schema.Struct({
        resolved: Schema.Boolean,
        action: shared.memoryConflictResolutionActionSchema,
        conflict: shared.memoryConflictSchema,
        memory: Schema.NullOr(memory.memorySchema),
        archivedMemoryIds: Schema.Array(Schema.String),
        note: Schema.optional(Schema.String),
      })
    )
  ),
});
