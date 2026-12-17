import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";
import { isoDateTimeSchema } from "../platform/common/base";
import * as channel from "./channel-target";
import * as schedule from "./schedule";

export const updateScheduleInputSchema = Schema.Struct({
  scheduleId: Schema.Trim.check(Schema.isMinLength(1)),
  type: Schema.optional(schedule.scheduleTypeSchema),
  title: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120))),
  content: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(4000))),
  taskPrompt: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(12_000))),
  triggerAt: Schema.optional(Schema.NullOr(isoDateTimeSchema)),
  cronExpr: Schema.optional(Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)))),
  timezone: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(80))),
  status: Schema.optional(schedule.scheduleStatusSchema),
  toolAllowlist: Schema.optional(Schema.NullOr(Schema.Array(Schema.Trim.check(Schema.isMinLength(1))).check(Schema.isMaxLength(128)))),
  maxSteps: Schema.optional(Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(128)))),
  timeoutMs: Schema.optional(Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(3_600_000)))),
  channelTarget: Schema.optional(Schema.NullOr(channel.channelTargetSchema)),
  deliverToConversation: Schema.optional(Schema.Boolean),
  input: Schema.optional(Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown))),
  blueprint: Schema.optional(Schema.NullOr(schedule.scheduleBlueprintSchema)),
});
export const updateScheduleDef = toolDefinition({
  name: "update_schedule",
  description: "Update an existing scheduled agent task. Use this to change timing, task prompt, status, or tool policy.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(updateScheduleInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(schedule.scheduleSchema)),
});
export type UpdateScheduleToolInput = typeof updateScheduleInputSchema.Type;
