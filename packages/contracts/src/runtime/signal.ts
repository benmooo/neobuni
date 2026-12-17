import { Schema } from "effect";

const signalStrengthSchema = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1));

const signalMetadataSchema = Schema.Record(Schema.String, Schema.Unknown);

const textSignalKindSchema = Schema.Literals([
  "support_request",
  "reflection_request",
  "planning_request",
  "warmth",
  "distress",
  "explicit_memory_reference",
  "topic_continuity",
]);

const memorySignalKindSchema = Schema.Literals(["unresolved_overlap", "recent_overlap", "personal_history_candidate", "relationship_candidate"]);

const scheduleSignalKindSchema = Schema.Literals(["upcoming_commitment", "schedule_disruption", "missed_commitment", "time_pressure"]);

const behavioralSignalKindSchema = Schema.Literals(["negative_trend", "withdrawal_pattern", "routine_shift", "initiative_drop"]);

const environmentalSignalKindSchema = Schema.Literals(["time_context", "location_context", "device_context", "ambient_context"]);

const textSignalSchema = Schema.Struct({
  kind: textSignalKindSchema,
  score: signalStrengthSchema,
  evidence: Schema.optional(Schema.Trim.check(Schema.isMinLength(1))),
  metadata: signalMetadataSchema,
});

const memorySignalSchema = Schema.Struct({
  kind: memorySignalKindSchema,
  score: signalStrengthSchema,
  memoryIds: Schema.Array(Schema.String),
  metadata: signalMetadataSchema,
});

const scheduleSignalSchema = Schema.Struct({
  kind: scheduleSignalKindSchema,
  score: signalStrengthSchema,
  scheduleIds: Schema.Array(Schema.String),
  metadata: signalMetadataSchema,
});

const behavioralSignalSchema = Schema.Struct({
  kind: behavioralSignalKindSchema,
  score: signalStrengthSchema,
  evidenceWindow: Schema.optional(Schema.Trim.check(Schema.isMinLength(1))),
  metadata: signalMetadataSchema,
});

const environmentalSignalSchema = Schema.Struct({
  kind: environmentalSignalKindSchema,
  score: signalStrengthSchema,
  metadata: signalMetadataSchema,
});

const signalSchema = Schema.Union([textSignalSchema, memorySignalSchema, scheduleSignalSchema, behavioralSignalSchema, environmentalSignalSchema]);

const signalSetSchema = Schema.Struct({
  textSignals: Schema.Array(textSignalSchema),
  memorySignals: Schema.Array(memorySignalSchema),
  scheduleSignals: Schema.Array(scheduleSignalSchema),
  behavioralSignals: Schema.Array(behavioralSignalSchema),
  environmentalSignals: Schema.Array(environmentalSignalSchema),
});

export {
  behavioralSignalKindSchema,
  behavioralSignalSchema,
  environmentalSignalKindSchema,
  environmentalSignalSchema,
  memorySignalKindSchema,
  memorySignalSchema,
  scheduleSignalKindSchema,
  scheduleSignalSchema,
  signalMetadataSchema,
  signalSchema,
  signalSetSchema,
  signalStrengthSchema,
  textSignalKindSchema,
  textSignalSchema,
};

export type BehavioralSignal = typeof behavioralSignalSchema.Type;
export type BehavioralSignalKind = typeof behavioralSignalKindSchema.Type;
export type EnvironmentalSignal = typeof environmentalSignalSchema.Type;
export type EnvironmentalSignalKind = typeof environmentalSignalKindSchema.Type;
export type MemorySignal = typeof memorySignalSchema.Type;
export type MemorySignalKind = typeof memorySignalKindSchema.Type;
export type ScheduleSignal = typeof scheduleSignalSchema.Type;
export type ScheduleSignalKind = typeof scheduleSignalKindSchema.Type;
export type Signal = typeof signalSchema.Type;
export type SignalSet = typeof signalSetSchema.Type;
export type SignalMetadata = typeof signalMetadataSchema.Type;
export type TextSignal = typeof textSignalSchema.Type;
export type TextSignalKind = typeof textSignalKindSchema.Type;
