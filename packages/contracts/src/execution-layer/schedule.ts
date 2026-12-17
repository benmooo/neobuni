import { Effect, Schema } from "effect";
import { isoDateTimeSchema } from "../platform/common/base";
import * as channel from "./channel-target";

export const scheduleTypeSchema = Schema.Literals(["reminder", "alarm", "monitor"]);
export const scheduleStatusSchema = Schema.Literals(["active", "paused", "completed", "cancelled"]);
export const scheduleDeliveryIntentSchema = Schema.Struct({
  conversationId: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
  channelTarget: Schema.NullOr(channel.channelTargetSchema).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
});
export const scheduleBlueprintSchema = Schema.Struct({
  version: Schema.Literal(1),
  prompt: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(12_000)),
  toolAllowlist: Schema.NullOr(Schema.Array(Schema.Trim.check(Schema.isMinLength(1))).check(Schema.isMaxLength(128))).pipe(
    Schema.withDecodingDefault(Effect.succeed(null))
  ),
  maxSteps: Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(128))).pipe(
    Schema.withDecodingDefault(Effect.succeed(null))
  ),
  timeoutMs: Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(3_600_000))).pipe(
    Schema.withDecodingDefault(Effect.succeed(null))
  ),
  deliveryIntent: Schema.NullOr(scheduleDeliveryIntentSchema).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
  input: Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
});
const createFields = {
  type: scheduleTypeSchema,
  title: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  content: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(4000)),
  triggerAt: Schema.NullOr(isoDateTimeSchema).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
  cronExpr: Schema.NullOr(Schema.Trim.check(Schema.isMaxLength(120))).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
  timezone: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(80)).pipe(Schema.withDecodingDefault(Effect.succeed("UTC"))),
  metadata: Schema.Record(Schema.String, Schema.Unknown).pipe(Schema.withDecodingDefault(Effect.succeed({}))),
  blueprint: Schema.optional(Schema.NullOr(scheduleBlueprintSchema)),
};
export const scheduleCreateSchema = Schema.Struct(createFields);
export const scheduleUpdateSchema = Schema.Struct({
  type: Schema.optional(scheduleTypeSchema),
  title: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120))),
  content: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(4000))),
  triggerAt: Schema.optional(Schema.NullOr(isoDateTimeSchema)),
  cronExpr: Schema.optional(Schema.NullOr(Schema.Trim.check(Schema.isMaxLength(120)))),
  timezone: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(80))),
  metadata: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
  blueprint: Schema.optional(Schema.NullOr(scheduleBlueprintSchema)),
  status: Schema.optional(scheduleStatusSchema),
});
export const scheduleSchema = Schema.Struct({
  ...createFields,
  id: Schema.String,
  profileId: Schema.String,
  status: scheduleStatusSchema,
  lastTriggeredAt: Schema.NullOr(isoDateTimeSchema),
  deliveredAt: Schema.NullOr(isoDateTimeSchema),
  lastMaterializedAt: Schema.optional(Schema.NullOr(isoDateTimeSchema)),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export type ScheduleCreateInput = typeof scheduleCreateSchema.Type;
export type ScheduleUpdateInput = typeof scheduleUpdateSchema.Type;
export type Schedule = typeof scheduleSchema.Type;
