import { Schema } from "effect";
import { idSchema, isoDateTimeSchema } from "../platform/common/base";

const runtimeTurnStatusSchema = Schema.Literals(["running", "completed", "failed", "aborted"]);
const runtimeExecutionSourceSchema = Schema.Literals(["chat", "task_run"]);

const runtimeSpanStatusSchema = Schema.Literals(["running", "completed", "failed", "skipped"]);

const runtimeStageSchema = Schema.Literals([
  "request_received",
  "user_message_persist",
  "turn_context_load",
  "goal_context_load",
  "signal_normalization",
  "retrieval_signals",
  "retrieval_plan",
  "temporal_recall",
  "graph_recall",
  "knowledge_recall",
  "evidence_fusion",
  "working_memory_build",
  "soul_runtime",
  "soul_decision",
  "response_spec_build",
  "prompt_build",
  "prompt_compile",
  "provider_stream",
  "tool_call",
  "assistant_message_persist",
  "turn_finalize",
]);

const jsonRecordSchema = Schema.Record(Schema.String, Schema.Unknown);
const nonNegativeIntSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const protectiveLevelSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(3));
const memoryRecallStrategySchema = Schema.Literals(["pre_recall", "tool_fallback", "skip"]);

const runtimeTurnSchema = Schema.Struct({
  id: idSchema,
  profileId: idSchema,
  conversationId: Schema.NullOr(idSchema),
  executionSource: runtimeExecutionSourceSchema,
  taskRunId: Schema.NullOr(idSchema),
  requestMessageId: Schema.NullOr(idSchema),
  responseMessageId: Schema.NullOr(idSchema),
  status: runtimeTurnStatusSchema,
  startedAt: isoDateTimeSchema,
  endedAt: Schema.NullOr(isoDateTimeSchema),
  durationMs: Schema.NullOr(nonNegativeIntSchema),
  providerKey: Schema.String,
  modelKey: Schema.String,
  protectiveLevel: Schema.NullOr(protectiveLevelSchema),
  primaryStance: Schema.NullOr(Schema.String),
  memoryCount: nonNegativeIntSchema,
  memoryRecallStrategy: Schema.NullOr(memoryRecallStrategySchema),
  preRecallCount: nonNegativeIntSchema,
  toolCallCount: nonNegativeIntSchema,
  hadToolFailures: Schema.Boolean,
  hadToolRecall: Schema.Boolean,
  errorCode: Schema.NullOr(Schema.String),
  errorJson: Schema.NullOr(jsonRecordSchema),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});

const runtimeSpanSchema = Schema.Struct({
  id: idSchema,
  turnId: idSchema,
  conversationId: Schema.NullOr(idSchema),
  stage: runtimeStageSchema,
  seq: nonNegativeIntSchema,
  status: runtimeSpanStatusSchema,
  startedAt: isoDateTimeSchema,
  endedAt: Schema.NullOr(isoDateTimeSchema),
  durationMs: Schema.NullOr(nonNegativeIntSchema),
  input: Schema.NullOr(jsonRecordSchema),
  output: Schema.NullOr(jsonRecordSchema),
  error: Schema.NullOr(jsonRecordSchema),
});

const runtimeTurnListQuerySchema = Schema.Struct({
  conversationId: idSchema,
});

const runtimeTurnParamSchema = Schema.Struct({
  turnId: idSchema,
});

export {
  runtimeExecutionSourceSchema,
  runtimeSpanSchema,
  runtimeSpanStatusSchema,
  runtimeStageSchema,
  runtimeTurnListQuerySchema,
  runtimeTurnParamSchema,
  runtimeTurnSchema,
  runtimeTurnStatusSchema,
};
