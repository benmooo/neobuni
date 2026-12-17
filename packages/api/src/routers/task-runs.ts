import { boundedString, Schema, standardSchema } from "@neobuni/contracts";
import { getRuntimeTurn, getTaskRun, listRuntimeSpansByTurn } from "@neobuni/db";
import { Effect } from "effect";

import { notFound, procedureWithInput, requireOwned, routesFor } from "./shared";

const taskRunsRoute = routesFor(["Task Runs"]);
const taskRunIdInput = standardSchema(Schema.Struct({ taskRunId: boundedString({ min: 1 }) }));
const requireTaskRun = (profileId: string, taskRunId: string) => requireOwned(getTaskRun(taskRunId), profileId, "task_run", taskRunId, "Task run not found");

export const taskRunsRouter = {
  get: procedureWithInput(
    "taskRuns.get",
    taskRunsRoute("GET", "/task-runs/{taskRunId}", "Get a task run", "Return one task run owned by the current profile with its status, attempt, and error."),
    taskRunIdInput,
    (input, context) => requireTaskRun(context.profileId, input.taskRunId)
  ),
  trace: procedureWithInput(
    "taskRuns.trace",
    taskRunsRoute("GET", "/task-runs/{taskRunId}/trace", "Get a task run trace", "Return a task run together with the runtime turn and spans it produced."),
    taskRunIdInput,
    (input, context) =>
      requireTaskRun(context.profileId, input.taskRunId).pipe(
        Effect.flatMap((taskRun) =>
          (taskRun.runtimeTurnId === null
            ? Effect.succeed(null)
            : getRuntimeTurn(taskRun.runtimeTurnId).pipe(
                Effect.flatMap((runtimeTurn) =>
                  runtimeTurn && runtimeTurn.profileId !== context.profileId
                    ? Effect.fail(notFound("runtime_turn", runtimeTurn.id, "Runtime turn not found"))
                    : Effect.succeed(runtimeTurn)
                )
              )
          ).pipe(
            Effect.flatMap((runtimeTurn) =>
              (runtimeTurn ? listRuntimeSpansByTurn(runtimeTurn.id) : Effect.succeed([])).pipe(Effect.map((spans) => ({ taskRun, runtimeTurn, spans })))
            )
          )
        )
      )
  ),
};
