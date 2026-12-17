import { toolDefinition } from "@tanstack/ai";
import { Effect, Schema } from "effect";
import { isoDateTimeSchema } from "../platform/common/base";
import * as channel from "./channel-target";
import * as schedule from "./schedule";

export const createScheduleInputSchema = Schema.Struct({
  type: schedule.scheduleTypeSchema.pipe(Schema.withDecodingDefault(Effect.succeed("monitor"))),
  title: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  content: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(4000))),
  taskPrompt: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(12_000)),
  triggerAt: Schema.optional(Schema.NullOr(isoDateTimeSchema)),
  cronExpr: Schema.optional(Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)))),
  timezone: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(80))),
  toolAllowlist: Schema.optional(Schema.NullOr(Schema.Array(Schema.Trim.check(Schema.isMinLength(1))).check(Schema.isMaxLength(128)))),
  maxSteps: Schema.optional(Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(128)))),
  timeoutMs: Schema.optional(Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(3_600_000)))),
  channelTarget: Schema.optional(Schema.NullOr(channel.channelTargetSchema)),
  deliverToConversation: Schema.optional(Schema.Boolean),
  input: Schema.optional(Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown))),
});
export const createScheduleOutputSchema = Schema.Struct({
  scheduleId: Schema.Trim.check(Schema.isMinLength(1)),
  status: schedule.scheduleStatusSchema,
  type: schedule.scheduleTypeSchema,
  triggerAt: Schema.NullOr(isoDateTimeSchema),
  cronExpr: Schema.NullOr(Schema.Trim.check(Schema.isMaxLength(120))),
  timezone: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
  blueprint: Schema.NullOr(schedule.scheduleBlueprintSchema),
});
export const createScheduleDef = toolDefinition({
  name: "create_schedule",
  description:
    "Create a generic scheduled agent task. Use this when the user wants Buni to run a future or recurring task automatically from a prompt and tool policy.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(createScheduleInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(createScheduleOutputSchema)),
});
export type CreateScheduleInput = typeof createScheduleInputSchema.Type;
export type CreateScheduleOutput = typeof createScheduleOutputSchema.Type;
