import { Effect, Schema } from "effect";
import { isoDateTimeSchema } from "../platform/common/base";

export const taskRunStatusSchema = Schema.Literals(["queued", "claimed", "running", "succeeded", "failed", "retry_scheduled", "cancelled"]);
export const taskRunToolPolicySchema = Schema.Struct({
  toolAllowlist: Schema.NullOr(Schema.Array(Schema.Trim.check(Schema.isMinLength(1))).check(Schema.isMaxLength(128))).pipe(
    Schema.withDecodingDefault(Effect.succeed(null))
  ),
  timeoutMs: Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(3_600_000))).pipe(
    Schema.withDecodingDefault(Effect.succeed(null))
  ),
  maxSteps: Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(128))).pipe(
    Schema.withDecodingDefault(Effect.succeed(null))
  ),
});
export const scheduledTaskActionProjectionSchema = Schema.Struct({
  operation: Schema.Literal("scheduled_task_execution"),
  idempotencyKey: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(256)),
  scheduleId: Schema.Trim.check(Schema.isMinLength(1)),
  scheduledFor: isoDateTimeSchema,
  promptSnapshot: Schema.Trim.check(Schema.isMinLength(1)),
  toolPolicySnapshot: Schema.NullOr(taskRunToolPolicySchema),
  inputSnapshot: Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)),
  requiresExternalReconciliation: Schema.Boolean,
});
export const taskRunSchema = Schema.Struct({
  id: Schema.Trim.check(Schema.isMinLength(1)),
  profileId: Schema.Trim.check(Schema.isMinLength(1)),
  scheduleId: Schema.Trim.check(Schema.isMinLength(1)),
  status: taskRunStatusSchema,
  scheduledFor: isoDateTimeSchema,
  promptSnapshot: Schema.Trim.check(Schema.isMinLength(1)),
  toolPolicySnapshot: Schema.NullOr(taskRunToolPolicySchema),
  inputSnapshot: Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)),
  attempt: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  maxAttempts: Schema.Int.check(Schema.isGreaterThan(0)),
  leaseOwner: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
  leaseExpiresAt: Schema.NullOr(isoDateTimeSchema),
  heartbeatAt: Schema.NullOr(isoDateTimeSchema),
  nextRetryAt: Schema.NullOr(isoDateTimeSchema),
  runtimeTurnId: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
  result: Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)),
  error: Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)),
  createdAt: isoDateTimeSchema,
  startedAt: Schema.NullOr(isoDateTimeSchema),
  finishedAt: Schema.NullOr(isoDateTimeSchema),
  updatedAt: isoDateTimeSchema,
});
export type TaskRun = typeof taskRunSchema.Type;
export type TaskRunStatus = typeof taskRunStatusSchema.Type;
export type TaskRunToolPolicy = typeof taskRunToolPolicySchema.Type;
export type ScheduledTaskActionProjection = typeof scheduledTaskActionProjectionSchema.Type;
