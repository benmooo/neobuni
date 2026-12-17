import { idSchema, isoDateTimeSchema } from "../platform/common/base";
import { array, defaulted, type Infer, literals, nullable, Schema, standardSchema, trimmedString } from "../schema";
import { runtimeSpanSchema, runtimeTurnSchema } from "./turn";

const nonNegativeIntSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const positiveIntSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1));

const runtimeRecentActivityQuerySchema = standardSchema(
  Schema.Struct({
    limit: defaulted(
      Schema.Union([Schema.Finite, Schema.FiniteFromString]).check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(50)),
      10
    ),
  })
);

const runtimeRecentActivitySchema = standardSchema(
  Schema.Struct({
    runningTurns: array(runtimeTurnSchema),
    recentProblemTurns: array(runtimeTurnSchema),
    recentFailedSpans: array(runtimeSpanSchema),
  })
);

const discordGatewaySidecarSessionStatusSchema = standardSchema(literals(["running", "degraded"]));

const discordGatewaySidecarReconcileStatusSchema = standardSchema(literals(["idle", "ok", "error"]));

const discordGatewaySidecarHeartbeatSchema = standardSchema(
  Schema.Struct({
    enabled: Schema.Boolean,
    startedAt: isoDateTimeSchema,
    observedAt: isoDateTimeSchema,
    heartbeatIntervalMs: positiveIntSchema,
    reconcileIntervalMs: positiveIntSchema,
    lastReconcileAt: nullable(isoDateTimeSchema),
    lastReconcileStatus: discordGatewaySidecarReconcileStatusSchema,
    lastReconcileErrorMessage: nullable(trimmedString({ min: 1 })),
    sessions: array(
      Schema.Struct({
        profileId: idSchema,
        appId: idSchema,
        status: discordGatewaySidecarSessionStatusSchema,
        startedAt: isoDateTimeSchema,
        lastEventAt: nullable(isoDateTimeSchema),
        lastRelayAt: nullable(isoDateTimeSchema),
        lastErrorAt: nullable(isoDateTimeSchema),
        lastErrorMessage: nullable(trimmedString({ min: 1 })),
      })
    ),
  })
);

const discordGatewaySidecarOpsStatusSchema = standardSchema(literals(["healthy", "degraded", "down", "disabled"]));

const discordGatewaySidecarOpsSchema = standardSchema(
  Schema.Struct({
    status: discordGatewaySidecarOpsStatusSchema,
    stale: Schema.Boolean,
    heartbeatAgeMs: nullable(nonNegativeIntSchema),
    staleAfterMs: nullable(positiveIntSchema),
    heartbeat: nullable(discordGatewaySidecarHeartbeatSchema),
  })
);

export {
  discordGatewaySidecarHeartbeatSchema,
  discordGatewaySidecarOpsSchema,
  discordGatewaySidecarOpsStatusSchema,
  discordGatewaySidecarReconcileStatusSchema,
  discordGatewaySidecarSessionStatusSchema,
  runtimeRecentActivityQuerySchema,
  runtimeRecentActivitySchema,
};

export type DiscordGatewaySidecarHeartbeat = Infer<typeof discordGatewaySidecarHeartbeatSchema>;
export type DiscordGatewaySidecarOps = Infer<typeof discordGatewaySidecarOpsSchema>;
export type DiscordGatewaySidecarOpsStatus = Infer<typeof discordGatewaySidecarOpsStatusSchema>;
export type DiscordGatewaySidecarReconcileStatus = Infer<typeof discordGatewaySidecarReconcileStatusSchema>;
export type DiscordGatewaySidecarSessionStatus = Infer<typeof discordGatewaySidecarSessionStatusSchema>;
export type RuntimeRecentActivity = Infer<typeof runtimeRecentActivitySchema>;
export type RuntimeRecentActivityQuery = Infer<typeof runtimeRecentActivityQuerySchema>;
