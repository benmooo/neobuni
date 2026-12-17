import { idSchema, isoDateTimeSchema } from "../platform/common/base";
import { literals, nullable, record, Schema, standardSchema } from "../schema";

const runtimeTurnStatusSchema = standardSchema(literals(["running", "completed", "failed", "aborted"]));
const runtimeExecutionSourceSchema = standardSchema(literals(["chat", "task_run"]));

const runtimeSpanStatusSchema = standardSchema(literals(["running", "completed", "failed", "skipped"]));

const runtimeStageSchema = standardSchema(
  literals([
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
  ])
);

const jsonRecordSchema = record(Schema.Unknown);
const nonNegativeIntSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const protectiveLevelSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(3));
const memoryRecallStrategySchema = literals(["pre_recall", "tool_fallback", "skip"]);

const runtimeTurnSchema = standardSchema(
  Schema.Struct({
    id: idSchema,
    profileId: idSchema,
    conversationId: nullable(idSchema),
    executionSource: runtimeExecutionSourceSchema,
    taskRunId: nullable(idSchema),
    requestMessageId: nullable(idSchema),
    responseMessageId: nullable(idSchema),
    status: runtimeTurnStatusSchema,
    startedAt: isoDateTimeSchema,
    endedAt: nullable(isoDateTimeSchema),
    durationMs: nullable(nonNegativeIntSchema),
    providerKey: Schema.String,
    modelKey: Schema.String,
    protectiveLevel: nullable(protectiveLevelSchema),
    primaryStance: nullable(Schema.String),
    memoryCount: nonNegativeIntSchema,
    memoryRecallStrategy: nullable(memoryRecallStrategySchema),
    preRecallCount: nonNegativeIntSchema,
    toolCallCount: nonNegativeIntSchema,
    hadToolFailures: Schema.Boolean,
    hadToolRecall: Schema.Boolean,
    errorCode: nullable(Schema.String),
    errorJson: nullable(jsonRecordSchema),
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
  })
);

const runtimeSpanSchema = standardSchema(
  Schema.Struct({
    id: idSchema,
    turnId: idSchema,
    conversationId: nullable(idSchema),
    stage: runtimeStageSchema,
    seq: nonNegativeIntSchema,
    status: runtimeSpanStatusSchema,
    startedAt: isoDateTimeSchema,
    endedAt: nullable(isoDateTimeSchema),
    durationMs: nullable(nonNegativeIntSchema),
    input: nullable(jsonRecordSchema),
    output: nullable(jsonRecordSchema),
    error: nullable(jsonRecordSchema),
  })
);

const runtimeTurnListQuerySchema = standardSchema(
  Schema.Struct({
    conversationId: idSchema,
  })
);

const runtimeTurnParamSchema = standardSchema(
  Schema.Struct({
    turnId: idSchema,
  })
);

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
