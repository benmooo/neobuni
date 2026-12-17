import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";
import { isoDateTimeSchema } from "../platform/common/base";
import * as schedule from "./schedule";

export const listSchedulesInputSchema = Schema.Struct({
  types: Schema.optional(Schema.Array(schedule.scheduleTypeSchema).check(Schema.isMinLength(1), Schema.isMaxLength(3))),
  statuses: Schema.optional(Schema.Array(schedule.scheduleStatusSchema).check(Schema.isMinLength(1), Schema.isMaxLength(4))),
  upcomingOnly: Schema.optional(Schema.Boolean),
  limit: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(100))),
});
export const listSchedulesOutputSchema = Schema.Struct({
  referenceNow: isoDateTimeSchema,
  count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  items: Schema.Array(
    Schema.Struct({
      id: Schema.Trim.check(Schema.isMinLength(1)),
      type: schedule.scheduleTypeSchema,
      status: schedule.scheduleStatusSchema,
      title: Schema.Trim.check(Schema.isMinLength(1)),
      content: Schema.Trim.check(Schema.isMinLength(1)),
      triggerAt: Schema.NullOr(isoDateTimeSchema),
      cronExpr: Schema.NullOr(Schema.Trim.check(Schema.isMaxLength(120))),
      timezone: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
      lastTriggeredAt: Schema.NullOr(isoDateTimeSchema),
      deliveredAt: Schema.NullOr(isoDateTimeSchema),
      createdAt: isoDateTimeSchema,
      updatedAt: isoDateTimeSchema,
    })
  ),
});
export const listSchedulesDef = toolDefinition({
  name: "list_schedules",
  description:
    "List the user's current schedules, reminders, alarms, or monitors. Use this when the user asks what reminders or scheduled items currently exist.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(listSchedulesInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(listSchedulesOutputSchema)),
});
export type ListSchedulesInput = typeof listSchedulesInputSchema.Type;
export type ListSchedulesOutput = typeof listSchedulesOutputSchema.Type;
