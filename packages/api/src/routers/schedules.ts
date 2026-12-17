import { boundedString, type ScheduleListItem, Schema, scheduleTaskRunListQuerySchema, standardSchema } from "@neobuni/contracts";
import { appendEvent, deleteSchedule, getSchedule, listSchedules, listTaskRunsBySchedule } from "@neobuni/db";
import { Effect } from "effect";

import { procedure, procedureWithInput, requireOwned, routesFor } from "./shared";

type TaskRunSummary = NonNullable<ScheduleListItem["latestTaskRun"]>;

const schedulesRoute = routesFor(["Schedules"]);
const scheduleIdInput = standardSchema(Schema.Struct({ scheduleId: boundedString({ min: 1 }) }));
const scheduleTaskRunListInput = standardSchema(Schema.Struct({ ...scheduleIdInput.fields, ...scheduleTaskRunListQuerySchema.fields }));
const toTaskRunSummary = (taskRun: TaskRunSummary): TaskRunSummary => ({
  id: taskRun.id,
  scheduleId: taskRun.scheduleId,
  status: taskRun.status,
  scheduledFor: taskRun.scheduledFor,
  attempt: taskRun.attempt,
  maxAttempts: taskRun.maxAttempts,
  runtimeTurnId: taskRun.runtimeTurnId,
  nextRetryAt: taskRun.nextRetryAt,
  error: taskRun.error,
  createdAt: taskRun.createdAt,
  startedAt: taskRun.startedAt,
  finishedAt: taskRun.finishedAt,
  updatedAt: taskRun.updatedAt,
});
const requireSchedule = (profileId: string, scheduleId: string) =>
  requireOwned(getSchedule(scheduleId), profileId, "schedule", scheduleId, "Schedule not found");

export const schedulesRouter = {
  list: procedure(
    "schedules.list",
    schedulesRoute("GET", "/schedules", "List schedules", "Return every schedule for the current profile with its latest task run."),
    (context) =>
      Effect.gen(function* () {
        const schedules = yield* listSchedules(context.profileId);
        return yield* Effect.all(
          schedules.map((schedule) =>
            listTaskRunsBySchedule(schedule.id, { limit: 1 }).pipe(
              Effect.map(([latestTaskRun]) => ({
                ...schedule,
                latestTaskRun: latestTaskRun ? toTaskRunSummary(latestTaskRun) : null,
              }))
            )
          ),
          { concurrency: "unbounded" }
        );
      })
  ),
  get: procedureWithInput(
    "schedules.get",
    schedulesRoute("GET", "/schedules/{scheduleId}", "Get a schedule", "Return one schedule owned by the current profile, or 404 when it does not exist."),
    scheduleIdInput,
    (input, context) => requireSchedule(context.profileId, input.scheduleId)
  ),
  listTaskRuns: procedureWithInput(
    "schedules.listTaskRuns",
    schedulesRoute(
      "GET",
      "/schedules/{scheduleId}/task-runs",
      "List runs for a schedule",
      "Return the most recent task runs of a schedule, newest first, capped by the limit query."
    ),
    scheduleTaskRunListInput,
    (input, context) =>
      requireSchedule(context.profileId, input.scheduleId).pipe(Effect.andThen(listTaskRunsBySchedule(input.scheduleId, { limit: input.limit })))
  ),
  remove: procedureWithInput(
    "schedules.remove",
    schedulesRoute("DELETE", "/schedules/{scheduleId}", "Delete a schedule", "Delete a schedule owned by the current profile and record a deletion event."),
    scheduleIdInput,
    (input, context) =>
      requireSchedule(context.profileId, input.scheduleId).pipe(
        Effect.andThen(deleteSchedule(input.scheduleId)),
        Effect.tap(() => appendEvent(context.profileId, "schedule.deleted", { scheduleId: input.scheduleId }))
      )
  ),
};
