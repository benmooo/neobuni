import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";
import * as memory from "../cognition-layer/memory";

export const markTaskDoneInputSchema = Schema.Struct({
  memoryId: Schema.Trim.check(Schema.isMinLength(1)),
  resolutionNote: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(1000))),
});
export const markTaskDoneDef = toolDefinition({
  name: "mark_task_done",
  description: "Mark a stored task memory as completed when the user says the commitment is finished or no longer open.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(markTaskDoneInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(
    Schema.toStandardSchemaV1(
      Schema.Struct({
        completed: Schema.Boolean,
        task: memory.memorySchema,
        note: Schema.optional(Schema.String),
      })
    )
  ),
});
