import * as base from "../platform/common/base";
import * as runtime from "../runtime/turn";
import * as schedule from "./schedule";
import * as k from "./schema-kit";
import * as m from "./task-run";

const f = m.taskRunSchema.fields;
export const taskRunSummarySchema = k.struct({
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
export const scheduleListItemSchema = k.struct({
  ...schedule.scheduleSchema.fields,
  latestTaskRun: k.nul(taskRunSummarySchema),
});
export const scheduleParamSchema = k.struct({ scheduleId: base.idSchema });
const coercedLimit = k.Schema.Unknown.pipe(
  k.Schema.decodeTo(k.Schema.Finite, {
    decode: k.SchemaGetter.transform((value: unknown) => {
      try {
        return Number(value);
      } catch {
        return Number.NaN;
      }
    }),
    encode: k.SchemaGetter.transform((value: number) => value),
  })
).check(k.Schema.isInt(), k.Schema.isGreaterThanOrEqualTo(1), k.Schema.isLessThanOrEqualTo(100));
export const scheduleTaskRunListQuerySchema = k.struct({
  limit: k.dflt(coercedLimit, 20),
});
export const taskRunParamSchema = k.struct({ taskRunId: base.idSchema });
export const taskRunTraceSchema = k.struct({
  taskRun: m.taskRunSchema,
  runtimeTurn: k.nul(runtime.runtimeTurnSchema),
  spans: k.list(runtime.runtimeSpanSchema),
});
export type ScheduleListItem = k.Infer<typeof scheduleListItemSchema>;
export type TaskRunSummary = k.Infer<typeof taskRunSummarySchema>;
export type TaskRunTrace = k.Infer<typeof taskRunTraceSchema>;
