import { array, type Infer, literals, optional, record, Schema, standardSchema, trimmedString, union } from "../schema";

const signalStrengthSchema = standardSchema(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)));

const signalMetadataSchema = standardSchema(record(Schema.Unknown));

const textSignalKindSchema = standardSchema(
  literals(["support_request", "reflection_request", "planning_request", "warmth", "distress", "explicit_memory_reference", "topic_continuity"])
);

const memorySignalKindSchema = standardSchema(literals(["unresolved_overlap", "recent_overlap", "personal_history_candidate", "relationship_candidate"]));

const scheduleSignalKindSchema = standardSchema(literals(["upcoming_commitment", "schedule_disruption", "missed_commitment", "time_pressure"]));

const behavioralSignalKindSchema = standardSchema(literals(["negative_trend", "withdrawal_pattern", "routine_shift", "initiative_drop"]));

const environmentalSignalKindSchema = standardSchema(literals(["time_context", "location_context", "device_context", "ambient_context"]));

const textSignalSchema = standardSchema(
  Schema.Struct({
    kind: textSignalKindSchema,
    score: signalStrengthSchema,
    evidence: optional(trimmedString({ min: 1 })),
    metadata: signalMetadataSchema,
  })
);

const memorySignalSchema = standardSchema(
  Schema.Struct({
    kind: memorySignalKindSchema,
    score: signalStrengthSchema,
    memoryIds: array(Schema.String),
    metadata: signalMetadataSchema,
  })
);

const scheduleSignalSchema = standardSchema(
  Schema.Struct({
    kind: scheduleSignalKindSchema,
    score: signalStrengthSchema,
    scheduleIds: array(Schema.String),
    metadata: signalMetadataSchema,
  })
);

const behavioralSignalSchema = standardSchema(
  Schema.Struct({
    kind: behavioralSignalKindSchema,
    score: signalStrengthSchema,
    evidenceWindow: optional(trimmedString({ min: 1 })),
    metadata: signalMetadataSchema,
  })
);

const environmentalSignalSchema = standardSchema(
  Schema.Struct({
    kind: environmentalSignalKindSchema,
    score: signalStrengthSchema,
    metadata: signalMetadataSchema,
  })
);

const signalSchema = standardSchema(union([textSignalSchema, memorySignalSchema, scheduleSignalSchema, behavioralSignalSchema, environmentalSignalSchema]));

const signalSetSchema = standardSchema(
  Schema.Struct({
    textSignals: array(textSignalSchema),
    memorySignals: array(memorySignalSchema),
    scheduleSignals: array(scheduleSignalSchema),
    behavioralSignals: array(behavioralSignalSchema),
    environmentalSignals: array(environmentalSignalSchema),
  })
);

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

export type BehavioralSignal = Infer<typeof behavioralSignalSchema>;
export type BehavioralSignalKind = Infer<typeof behavioralSignalKindSchema>;
export type EnvironmentalSignal = Infer<typeof environmentalSignalSchema>;
export type EnvironmentalSignalKind = Infer<typeof environmentalSignalKindSchema>;
export type MemorySignal = Infer<typeof memorySignalSchema>;
export type MemorySignalKind = Infer<typeof memorySignalKindSchema>;
export type ScheduleSignal = Infer<typeof scheduleSignalSchema>;
export type ScheduleSignalKind = Infer<typeof scheduleSignalKindSchema>;
export type Signal = Infer<typeof signalSchema>;
export type SignalSet = Infer<typeof signalSetSchema>;
export type SignalMetadata = Infer<typeof signalMetadataSchema>;
export type TextSignal = Infer<typeof textSignalSchema>;
export type TextSignalKind = Infer<typeof textSignalKindSchema>;
