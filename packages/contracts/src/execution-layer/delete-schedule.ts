import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";

export const deleteScheduleInputSchema = Schema.Struct({
  scheduleId: Schema.Trim.check(Schema.isMinLength(1)),
});
export const deleteScheduleOutputSchema = Schema.Struct({
  scheduleId: Schema.Trim.check(Schema.isMinLength(1)),
  deleted: Schema.Boolean,
});
export const deleteScheduleDef = toolDefinition({
  name: "delete_schedule",
  description: "Delete a scheduled task blueprint. Use this when the user asks to remove a schedule entirely.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(deleteScheduleInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(deleteScheduleOutputSchema)),
});
