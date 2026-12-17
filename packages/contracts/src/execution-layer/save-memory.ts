import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";
import * as memory from "../cognition-layer/memory";
import * as shared from "./memory-tool-shared";

export const saveMemoryInputSchema = shared.chatMemoryDraftSchema;
export const saveMemoryDef = toolDefinition({
  name: "save_memory",
  description:
    "Save a durable personal memory for the user. Use this only for stable facts, preferences, commitments, or notable events worth recalling later.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(saveMemoryInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(
    Schema.toStandardSchemaV1(
      Schema.Struct({
        saved: Schema.Boolean,
        memory: Schema.NullOr(memory.memorySchema),
        duplicateOfMemoryId: Schema.optional(Schema.String),
        conflict: Schema.optional(Schema.NullOr(shared.memoryConflictSchema)),
        note: Schema.optional(Schema.String),
      })
    )
  ),
});
