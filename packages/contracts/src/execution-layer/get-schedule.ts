import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";
import * as schedule from "./schedule";

export const getScheduleInputSchema = Schema.Struct({
  scheduleId: Schema.Trim.check(Schema.isMinLength(1)),
});
export const getScheduleDef = toolDefinition({
  name: "get_schedule",
  description: "Get one schedule by id. Use this when the user asks for the details of a specific scheduled task.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(getScheduleInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(schedule.scheduleSchema)),
});
