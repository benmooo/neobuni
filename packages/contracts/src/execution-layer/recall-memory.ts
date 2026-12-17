import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";

export const recallMemoryInputSchema = Schema.Struct({
  query: Schema.Trim.check(Schema.isMinLength(1)),
  keywords: Schema.optional(Schema.mutable(Schema.Array(Schema.Trim.check(Schema.isMinLength(1)))).check(Schema.isMaxLength(8))),
  limit: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(8))),
});
export const recallMemoryDef = toolDefinition({
  name: "recall_memory",
  description: "Search the user's long-term memory for relevant personal context when needed.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(recallMemoryInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(
    Schema.toStandardSchemaV1(
      Schema.Struct({
        recalled: Schema.Boolean,
        query: Schema.String,
        keywords: Schema.Array(Schema.String),
        memories: Schema.Array(
          Schema.Struct({
            id: Schema.String,
            content: Schema.String,
            type: Schema.String,
            keywords: Schema.Array(Schema.String),
            importance: Schema.Finite,
            similarity: Schema.Finite,
          })
        ),
        error: Schema.optional(Schema.String),
      })
    )
  ),
});
