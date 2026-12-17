import { Effect, Schema } from "effect";
import { idSchema, isoDateTimeSchema } from "../platform/common/base";

import { runtimeSpanSchema, runtimeTurnSchema } from "./turn";

const nonNegativeIntSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const positiveIntSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1));

const runtimeRecentActivityQuerySchema = Schema.Struct({
  limit: Schema.Union([Schema.Finite, Schema.FiniteFromString])
    .check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(50))
    .pipe(Schema.withDecodingDefault(Effect.succeed(10))),
});

const runtimeRecentActivitySchema = Schema.Struct({
  runningTurns: Schema.Array(runtimeTurnSchema),
  recentProblemTurns: Schema.Array(runtimeTurnSchema),
  recentFailedSpans: Schema.Array(runtimeSpanSchema),
});

const discordGatewaySidecarSessionStatusSchema = Schema.Literals(["running", "degraded"]);

const discordGatewaySidecarReconcileStatusSchema = Schema.Literals(["idle", "ok", "error"]);

const discordGatewaySidecarHeartbeatSchema = Schema.Struct({
  enabled: Schema.Boolean,
  startedAt: isoDateTimeSchema,
  observedAt: isoDateTimeSchema,
  heartbeatIntervalMs: positiveIntSchema,
  reconcileIntervalMs: positiveIntSchema,
  lastReconcileAt: Schema.NullOr(isoDateTimeSchema),
  lastReconcileStatus: discordGatewaySidecarReconcileStatusSchema,
  lastReconcileErrorMessage: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
  sessions: Schema.Array(
    Schema.Struct({
      profileId: idSchema,
      appId: idSchema,
      status: discordGatewaySidecarSessionStatusSchema,
      startedAt: isoDateTimeSchema,
      lastEventAt: Schema.NullOr(isoDateTimeSchema),
      lastRelayAt: Schema.NullOr(isoDateTimeSchema),
      lastErrorAt: Schema.NullOr(isoDateTimeSchema),
      lastErrorMessage: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
    })
  ),
});

const discordGatewaySidecarOpsStatusSchema = Schema.Literals(["healthy", "degraded", "down", "disabled"]);

const discordGatewaySidecarOpsSchema = Schema.Struct({
  status: discordGatewaySidecarOpsStatusSchema,
  stale: Schema.Boolean,
  heartbeatAgeMs: Schema.NullOr(nonNegativeIntSchema),
  staleAfterMs: Schema.NullOr(positiveIntSchema),
  heartbeat: Schema.NullOr(discordGatewaySidecarHeartbeatSchema),
});

export {
  discordGatewaySidecarHeartbeatSchema,
  discordGatewaySidecarOpsSchema,
  discordGatewaySidecarOpsStatusSchema,
  discordGatewaySidecarReconcileStatusSchema,
  discordGatewaySidecarSessionStatusSchema,
  runtimeRecentActivityQuerySchema,
  runtimeRecentActivitySchema,
};

export type DiscordGatewaySidecarHeartbeat = typeof discordGatewaySidecarHeartbeatSchema.Type;
export type DiscordGatewaySidecarOps = typeof discordGatewaySidecarOpsSchema.Type;
export type DiscordGatewaySidecarOpsStatus = typeof discordGatewaySidecarOpsStatusSchema.Type;
export type DiscordGatewaySidecarReconcileStatus = typeof discordGatewaySidecarReconcileStatusSchema.Type;
export type DiscordGatewaySidecarSessionStatus = typeof discordGatewaySidecarSessionStatusSchema.Type;
export type RuntimeRecentActivity = typeof runtimeRecentActivitySchema.Type;
export type RuntimeRecentActivityQuery = typeof runtimeRecentActivityQuerySchema.Type;
