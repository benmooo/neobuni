import { memorySliceSchema } from "../cognition-layer/memory-system";
import { isoDateTimeSchema } from "../platform/common/base";
import { array, type Infer, isoDateTimeString, literals, nullable, Schema, standardSchema, trimmedString } from "../schema";
import { signalSetSchema } from "./signal";
import { runtimeTurnStatusSchema } from "./turn";

const memoryRecallStrategySchema = literals(["pre_recall", "tool_fallback", "skip"]);

const protectiveLevelSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(3));

const turnInputSchema = standardSchema(
  Schema.Struct({
    profileId: trimmedString({ min: 1 }),
    conversationId: trimmedString({ min: 1 }),
    latestUserText: Schema.String,
    timezone: nullable(trimmedString({ min: 1 })),
    now: isoDateTimeString,
  })
);

const previousRuntimeStateSchema = standardSchema(
  Schema.Struct({
    protectiveLevel: nullable(protectiveLevelSchema),
    primaryStance: nullable(Schema.String),
    memoryRecallStrategy: nullable(memoryRecallStrategySchema),
  })
);

const scheduleSignalInputSchema = standardSchema(
  Schema.Struct({
    id: trimmedString({ min: 1 }),
    type: literals(["reminder", "alarm", "monitor"]),
    title: trimmedString({ min: 1 }),
    triggerAt: nullable(isoDateTimeSchema),
    timezone: trimmedString({ min: 1 }),
    status: literals(["active", "paused", "completed", "cancelled"]),
  })
);

const runtimeTurnSignalInputSchema = standardSchema(
  Schema.Struct({
    id: trimmedString({ min: 1 }),
    status: runtimeTurnStatusSchema,
    protectiveLevel: nullable(protectiveLevelSchema),
    primaryStance: nullable(Schema.String),
    memoryRecallStrategy: nullable(memoryRecallStrategySchema),
    toolCallCount: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    startedAt: isoDateTimeSchema,
  })
);

const signalContextEnvironmentSchema = standardSchema(
  Schema.Struct({
    effectiveTimezone: trimmedString({ min: 1 }),
  })
);

const signalContextSchema = standardSchema(
  Schema.Struct({
    schedules: array(scheduleSignalInputSchema),
    recentRuntimeTurns: array(runtimeTurnSignalInputSchema),
    environment: signalContextEnvironmentSchema,
  })
);

const turnContextSchema = standardSchema(
  Schema.Struct({
    input: turnInputSchema,
    recentUserTexts: array(Schema.String),
    signals: signalSetSchema,
    signalContext: signalContextSchema,
    unresolvedSlices: array(memorySliceSchema),
    recentSlices: array(memorySliceSchema),
    previousRuntimeState: nullable(previousRuntimeStateSchema),
  })
);

export {
  previousRuntimeStateSchema,
  runtimeTurnSignalInputSchema,
  scheduleSignalInputSchema,
  signalContextEnvironmentSchema,
  signalContextSchema,
  turnContextSchema,
  turnInputSchema,
};

export type PreviousRuntimeState = Infer<typeof previousRuntimeStateSchema>;
export type RuntimeTurnSignalInput = Infer<typeof runtimeTurnSignalInputSchema>;
export type ScheduleSignalInput = Infer<typeof scheduleSignalInputSchema>;
export type SignalContext = Infer<typeof signalContextSchema>;
export type SignalContextEnvironment = Infer<typeof signalContextEnvironmentSchema>;
export type TurnContext = Infer<typeof turnContextSchema>;
export type TurnInput = Infer<typeof turnInputSchema>;
