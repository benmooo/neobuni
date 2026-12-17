import { Schema } from "effect";
import { memorySliceSchema } from "../cognition-layer/memory-system";
import { isoDateTimeSchema } from "../platform/common/base";

import { signalSetSchema } from "./signal";
import { runtimeTurnStatusSchema } from "./turn";

const memoryRecallStrategySchema = Schema.Literals(["pre_recall", "tool_fallback", "skip"]);

const protectiveLevelSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(3));

const turnInputSchema = Schema.Struct({
  profileId: Schema.Trim.check(Schema.isMinLength(1)),
  conversationId: Schema.Trim.check(Schema.isMinLength(1)),
  latestUserText: Schema.String,
  timezone: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
  now: isoDateTimeSchema,
});

const previousRuntimeStateSchema = Schema.Struct({
  protectiveLevel: Schema.NullOr(protectiveLevelSchema),
  primaryStance: Schema.NullOr(Schema.String),
  memoryRecallStrategy: Schema.NullOr(memoryRecallStrategySchema),
});

const scheduleSignalInputSchema = Schema.Struct({
  id: Schema.Trim.check(Schema.isMinLength(1)),
  type: Schema.Literals(["reminder", "alarm", "monitor"]),
  title: Schema.Trim.check(Schema.isMinLength(1)),
  triggerAt: Schema.NullOr(isoDateTimeSchema),
  timezone: Schema.Trim.check(Schema.isMinLength(1)),
  status: Schema.Literals(["active", "paused", "completed", "cancelled"]),
});

const runtimeTurnSignalInputSchema = Schema.Struct({
  id: Schema.Trim.check(Schema.isMinLength(1)),
  status: runtimeTurnStatusSchema,
  protectiveLevel: Schema.NullOr(protectiveLevelSchema),
  primaryStance: Schema.NullOr(Schema.String),
  memoryRecallStrategy: Schema.NullOr(memoryRecallStrategySchema),
  toolCallCount: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  startedAt: isoDateTimeSchema,
});

const signalContextEnvironmentSchema = Schema.Struct({
  effectiveTimezone: Schema.Trim.check(Schema.isMinLength(1)),
});

const signalContextSchema = Schema.Struct({
  schedules: Schema.Array(scheduleSignalInputSchema),
  recentRuntimeTurns: Schema.Array(runtimeTurnSignalInputSchema),
  environment: signalContextEnvironmentSchema,
});

const turnContextSchema = Schema.Struct({
  input: turnInputSchema,
  recentUserTexts: Schema.Array(Schema.String),
  signals: signalSetSchema,
  signalContext: signalContextSchema,
  unresolvedSlices: Schema.Array(memorySliceSchema),
  recentSlices: Schema.Array(memorySliceSchema),
  previousRuntimeState: Schema.NullOr(previousRuntimeStateSchema),
});

export {
  previousRuntimeStateSchema,
  runtimeTurnSignalInputSchema,
  scheduleSignalInputSchema,
  signalContextEnvironmentSchema,
  signalContextSchema,
  turnContextSchema,
  turnInputSchema,
};

export type PreviousRuntimeState = typeof previousRuntimeStateSchema.Type;
export type RuntimeTurnSignalInput = typeof runtimeTurnSignalInputSchema.Type;
export type ScheduleSignalInput = typeof scheduleSignalInputSchema.Type;
export type SignalContext = typeof signalContextSchema.Type;
export type SignalContextEnvironment = typeof signalContextEnvironmentSchema.Type;
export type TurnContext = typeof turnContextSchema.Type;
export type TurnInput = typeof turnInputSchema.Type;
