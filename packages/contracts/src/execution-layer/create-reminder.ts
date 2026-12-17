import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";
import { isoDateTimeSchema } from "../platform/common/base";
import * as schedule from "./schedule";

export const createReminderInputSchema = Schema.Struct({
  title: Schema.Trim.check(Schema.isMinLength(1)),
  content: Schema.Trim.check(Schema.isMinLength(1)),
  triggerAt: isoDateTimeSchema,
  timezone: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(80))),
});
export const createReminderDef = toolDefinition({
  name: "create_reminder",
  description:
    "Create a reminder in the user's schedule. Provide the final absolute triggerAt yourself. If you need an authoritative current time before reasoning about relative dates or times, call now first.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(createReminderInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(
    Schema.toStandardSchemaV1(
      Schema.Struct({
        scheduleId: Schema.String,
        created: Schema.Boolean,
        triggerAt: isoDateTimeSchema,
        timezone: Schema.String,
        localDisplay: Schema.String,
        blueprint: Schema.optional(Schema.NullOr(schedule.scheduleBlueprintSchema)),
        note: Schema.optional(Schema.String),
      })
    )
  ),
});
