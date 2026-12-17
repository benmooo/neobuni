import { Effect, Schema } from "effect";
import * as base from "../platform/common/base";
import * as runtime from "../runtime/turn";
import * as schedule from "./schedule";

import * as m from "./task-run";

const f = m.taskRunSchema.fields;
export const taskRunSummarySchema = Schema.Struct({
  id: f.id,
  scheduleId: f.scheduleId,
  status: f.status,
  scheduledFor: f.scheduledFor,
  attempt: f.attempt,
  maxAttempts: f.maxAttempts,
  runtimeTurnId: f.runtimeTurnId,
  nextRetryAt: f.nextRetryAt,
  error: f.error,
  createdAt: f.createdAt,
  startedAt: f.startedAt,
  finishedAt: f.finishedAt,
  updatedAt: f.updatedAt,
});
export const scheduleListItemSchema = Schema.Struct({
  ...schedule.scheduleSchema.fields,
  latestTaskRun: Schema.NullOr(taskRunSummarySchema),
});
export const scheduleParamSchema = Schema.Struct({ scheduleId: base.idSchema });
const coercedLimit = Schema.Union([Schema.Finite, Schema.FiniteFromString]).check(
  Schema.isInt(),
  Schema.isGreaterThanOrEqualTo(1),
  Schema.isLessThanOrEqualTo(100)
);
export const scheduleTaskRunListQuerySchema = Schema.Struct({
  limit: coercedLimit.pipe(Schema.withDecodingDefault(Effect.succeed(20))),
});
export const taskRunParamSchema = Schema.Struct({ taskRunId: base.idSchema });
export const taskRunTraceSchema = Schema.Struct({
  taskRun: m.taskRunSchema,
  runtimeTurn: Schema.NullOr(runtime.runtimeTurnSchema),
  spans: Schema.mutable(Schema.Array(runtime.runtimeSpanSchema)),
});
export type ScheduleListItem = typeof scheduleListItemSchema.Type;
export type TaskRunSummary = typeof taskRunSummarySchema.Type;
export type TaskRunTrace = typeof taskRunTraceSchema.Type;
