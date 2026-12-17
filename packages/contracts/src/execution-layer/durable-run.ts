import { Schema } from "effect";
import { isoDateTimeSchema } from "../platform/common/base";

export const durableRunStatusSchema = Schema.Literals(["queued", "claimed", "running", "succeeded", "failed", "retry_scheduled", "cancelled"]);
export const durableRunLeaseSchema = Schema.Struct({
  leaseOwner: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
  leaseExpiresAt: Schema.NullOr(isoDateTimeSchema),
});
export const durableRunStateSchema = Schema.Struct({
  status: durableRunStatusSchema,
  attempt: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  maxAttempts: Schema.Int.check(Schema.isGreaterThan(0)),
  leaseExpiresAt: Schema.NullOr(isoDateTimeSchema),
  nextRetryAt: Schema.NullOr(isoDateTimeSchema),
});
export type DurableRunLease = typeof durableRunLeaseSchema.Type;
export type DurableRunState = typeof durableRunStateSchema.Type;
export type DurableRunStatus = typeof durableRunStatusSchema.Type;
