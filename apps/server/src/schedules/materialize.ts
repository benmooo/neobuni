import { projectLegacyTaskRunAsAction } from "@neobuni/core";
import { appendEvent, createTaskRun, type Database, type DbFailure, getTaskRunByScheduleAndScheduledFor, updateSchedule } from "@neobuni/db";
import { Effect } from "effect";

import { buildFallbackPrompt, buildMaterializedToolPolicySnapshot, compileScheduleExecutionPrompt } from "./materialized-task-config";
import { getNextCronTriggerAt } from "./recurrence";
import { asRecord } from "./types";

type PersistedSchedule = NonNullable<Effect.Success<ReturnType<typeof updateSchedule>>>;
interface MaterializeScheduleResult {
  completed: boolean;
  materialized: boolean;
  nextTriggerAt: string | null;
  scheduledFor: string | null;
  scheduleId: string;
  taskRunId: string | null;
}

const buildTaskRunInput = (schedule: PersistedSchedule, scheduledFor: string) => {
  const blueprint = asRecord(schedule.blueprint);
  return {
    profileId: schedule.profileId,
    scheduleId: schedule.id,
    scheduledFor,
    promptSnapshot: asRecord(schedule.blueprint) ? compileScheduleExecutionPrompt({ schedule, scheduledFor }) : buildFallbackPrompt(schedule),
    toolPolicySnapshot: { ...buildMaterializedToolPolicySnapshot(schedule) },
    inputSnapshot: {
      scheduleId: schedule.id,
      scheduleType: schedule.type,
      timezone: schedule.timezone,
      scheduledFor,
      source: "schedule_materializer",
      metadata: schedule.metadata,
      blueprintInput: asRecord(blueprint.input),
      deliveryIntent: asRecord(blueprint.deliveryIntent),
    },
  };
};

const createOrReuseTaskRun = Effect.fnUntraced(function* (schedule: PersistedSchedule, scheduledFor: string) {
  return yield* createTaskRun(buildTaskRunInput(schedule, scheduledFor)).pipe(
    Effect.catchTag("ConflictError", (error) =>
      Effect.gen(function* () {
        const existing = yield* getTaskRunByScheduleAndScheduledFor({
          scheduleId: schedule.id,
          scheduledFor,
        });
        return existing ?? (yield* Effect.fail(error));
      })
    )
  );
});

const materializeDueSchedule = Effect.fnUntraced(function* (input: {
  nowIso: string;
  schedule: PersistedSchedule;
}): Effect.fn.Return<MaterializeScheduleResult, DbFailure, Database> {
  const scheduledFor = input.schedule.triggerAt;
  if (!scheduledFor) {
    return {
      scheduleId: input.schedule.id,
      taskRunId: null,
      scheduledFor: null,
      materialized: false,
      nextTriggerAt: null,
      completed: false,
    };
  }
  const taskRun = yield* createOrReuseTaskRun(input.schedule, scheduledFor);
  const nextTriggerAt = input.schedule.cronExpr
    ? getNextCronTriggerAt({
        cronExpr: input.schedule.cronExpr,
        timezone: input.schedule.timezone,
        afterIso: input.nowIso,
      })
    : null;
  const completed = input.schedule.cronExpr === null;
  yield* updateSchedule(input.schedule.id, {
    triggerAt: nextTriggerAt,
    status: completed ? "completed" : input.schedule.status,
    lastMaterializedAt: input.nowIso,
  });
  const legacyActionProjection = projectLegacyTaskRunAsAction(taskRun);
  yield* appendEvent(input.schedule.profileId, "schedule.materialized", {
    scheduleId: input.schedule.id,
    taskRunId: taskRun.id,
    scheduledFor,
    nextTriggerAt,
    completed,
    legacyActionProjection: {
      operation: legacyActionProjection.operation,
      idempotencyKey: legacyActionProjection.idempotencyKey,
      requiresExternalReconciliation: legacyActionProjection.requiresExternalReconciliation,
    },
  });
  return {
    scheduleId: input.schedule.id,
    taskRunId: taskRun.id,
    scheduledFor,
    materialized: true,
    nextTriggerAt,
    completed,
  };
});

export { buildFallbackPrompt, materializeDueSchedule };
