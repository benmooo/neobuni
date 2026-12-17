import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";
import * as memory from "../cognition-layer/memory";
import * as shared from "./memory-tool-shared";

export const updateMemoryInputSchema = Schema.Struct({
  content: Schema.optional(shared.chatMemoryDraftSchema.fields.content),
  type: Schema.optional(shared.chatMemoryDraftSchema.fields.type),
  keywords: shared.chatMemoryDraftSchema.fields.keywords,
  importance: shared.chatMemoryDraftSchema.fields.importance,
  unresolved: shared.chatMemoryDraftSchema.fields.unresolved,
  memoryId: Schema.Trim.check(Schema.isMinLength(1)),
  status: Schema.optional(memory.memoryStatusSchema),
}).check(
  Schema.makeFilter((value) =>
    value.content !== undefined ||
    value.type !== undefined ||
    value.keywords !== undefined ||
    value.importance !== undefined ||
    value.unresolved !== undefined ||
    value.status !== undefined
      ? undefined
      : "update_memory requires at least one field to change."
  )
);
export const updateMemoryDef = toolDefinition({
  name: "update_memory",
  description: "Update an existing durable memory when the user corrects, clarifies, or changes previously stored context.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(updateMemoryInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(
    Schema.toStandardSchemaV1(
      Schema.Struct({
        updated: Schema.Boolean,
        memory: Schema.NullOr(memory.memorySchema),
        conflict: Schema.optional(Schema.NullOr(shared.memoryConflictSchema)),
        note: Schema.optional(Schema.String),
      })
    )
  ),
});
