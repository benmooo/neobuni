import { taskRunStatusSchema } from "@neobuni/contracts";
import {
  canStartDurableRun,
  isCancellableDurableRun,
  isClaimableDurableRun,
  makeCancellationPatch,
  makeClaimPatch,
  makeCompletionPatch,
  makeFailurePatch,
  makeStartPatch,
  makeTaskRun,
} from "@neobuni/core";
import { and, asc, desc, eq, inArray, isNull, lte, or } from "drizzle-orm";
import { Effect } from "effect";

import { many, oneMap, write } from "../repo-helpers";
import { taskRunsTable } from "../schema";
import { decodeValue, encodeJson, jsonRecordSchema, nullableJsonRecordSchema, parseJson } from "../schema-codec";

const createTaskRunRecord = makeTaskRun();

const toTaskRun = (row: typeof taskRunsTable.$inferSelect) => {
  const { status, toolPolicySnapshotJson, inputSnapshotJson, resultJson, errorJson, ...rest } = row;
  return {
    ...rest,
    status: decodeValue(taskRunStatusSchema, status),
    toolPolicySnapshot: parseJson(nullableJsonRecordSchema, toolPolicySnapshotJson, null),
    inputSnapshot: parseJson(nullableJsonRecordSchema, inputSnapshotJson, null),
    result: parseJson(nullableJsonRecordSchema, resultJson, null),
    error: parseJson(nullableJsonRecordSchema, errorJson, null),
  };
};

const claimableWhere = (nowIso: string, profileId?: string) =>
  and(
    ...(profileId ? [eq(taskRunsTable.profileId, profileId)] : []),
    or(
      and(
        inArray(taskRunsTable.status, ["queued", "retry_scheduled"]),
        or(isNull(taskRunsTable.nextRetryAt), lte(taskRunsTable.nextRetryAt, nowIso)),
        or(isNull(taskRunsTable.leaseExpiresAt), lte(taskRunsTable.leaseExpiresAt, nowIso))
      ),
      and(eq(taskRunsTable.status, "claimed"), lte(taskRunsTable.leaseExpiresAt, nowIso))
    )
  );

const createTaskRun = (input: {
  profileId: string;
  scheduleId: string;
  scheduledFor: string;
  promptSnapshot: string;
  toolPolicySnapshot?: Record<string, unknown> | null;
  inputSnapshot?: Record<string, unknown> | null;
  maxAttempts?: number;
}) =>
  Effect.gen(function* () {
    const record = {
      ...createTaskRunRecord(input),
      toolPolicySnapshotJson: encodeJson(nullableJsonRecordSchema, input.toolPolicySnapshot ?? null),
      inputSnapshotJson: encodeJson(nullableJsonRecordSchema, input.inputSnapshot ?? null),
    };
    yield* write("createTaskRun", (db) => db.insert(taskRunsTable).values(record));
    return toTaskRun(record);
  });

const getTaskRun = (taskRunId: string) =>
  oneMap("getTaskRun", (db) => db.select().from(taskRunsTable).where(eq(taskRunsTable.id, taskRunId)).limit(1), toTaskRun);

const listTaskRunsBySchedule = (scheduleId: string, input?: { limit?: number }) =>
  many(
    "listTaskRunsBySchedule",
    (db) => {
      const query = db
        .select()
        .from(taskRunsTable)
        .where(eq(taskRunsTable.scheduleId, scheduleId))
        .orderBy(desc(taskRunsTable.createdAt), desc(taskRunsTable.scheduledFor));
      return input?.limit === undefined ? query : query.limit(input.limit);
    },
    toTaskRun
  );

const getTaskRunByScheduleAndScheduledFor = (input: { scheduleId: string; scheduledFor: string }) =>
  oneMap(
    "getTaskRunByScheduleAndScheduledFor",
    (db) =>
      db
        .select()
        .from(taskRunsTable)
        .where(and(eq(taskRunsTable.scheduleId, input.scheduleId), eq(taskRunsTable.scheduledFor, input.scheduledFor)))
        .limit(1),
    toTaskRun
  );

const listClaimableTaskRuns = (input: { nowIso: string; profileId?: string; limit: number }) =>
  many(
    "listClaimableTaskRuns",
    (db) =>
      db
        .select()
        .from(taskRunsTable)
        .where(claimableWhere(input.nowIso, input.profileId))
        .orderBy(asc(taskRunsTable.scheduledFor), asc(taskRunsTable.createdAt))
        .limit(input.limit),
    toTaskRun
  ).pipe(
    Effect.map((runs) =>
      runs.filter((run) =>
        isClaimableDurableRun({
          status: run.status,
          leaseExpiresAt: run.leaseExpiresAt,
          nextRetryAt: run.nextRetryAt,
          nowIso: input.nowIso,
        })
      )
    )
  );

const updateTaskRun = (taskRunId: string, patch: Partial<typeof taskRunsTable.$inferInsert>) =>
  oneMap("updateTaskRun", (db) => db.update(taskRunsTable).set(patch).where(eq(taskRunsTable.id, taskRunId)).returning(), toTaskRun);

const claimTaskRun = (input: { taskRunId: string; nowIso: string; leaseOwner: string; leaseExpiresAt: string }) =>
  oneMap(
    "claimTaskRun",
    (db) =>
      db
        .update(taskRunsTable)
        .set({ ...makeClaimPatch(input), heartbeatAt: input.nowIso })
        .where(and(eq(taskRunsTable.id, input.taskRunId), claimableWhere(input.nowIso)))
        .returning(),
    toTaskRun
  );

const startTaskRun = (taskRunId: string, input?: { nowIso?: string; runtimeTurnId?: string | null }) =>
  Effect.gen(function* () {
    const current = yield* getTaskRun(taskRunId);
    if (!(current && canStartDurableRun(current.status))) {
      return null;
    }
    const nowIso = input?.nowIso ?? new Date().toISOString();
    return yield* updateTaskRun(taskRunId, {
      ...makeStartPatch({ attempt: current.attempt, nowIso }),
      runtimeTurnId: input?.runtimeTurnId === undefined ? current.runtimeTurnId : input.runtimeTurnId,
      startedAt: current.startedAt ?? nowIso,
      heartbeatAt: nowIso,
    });
  });

const heartbeatTaskRun = (taskRunId: string, input: { nowIso: string; leaseExpiresAt: string }) =>
  updateTaskRun(taskRunId, { heartbeatAt: input.nowIso, leaseExpiresAt: input.leaseExpiresAt, updatedAt: input.nowIso });

const attachTaskRunRuntimeTurn = (taskRunId: string, runtimeTurnId: string) => updateTaskRun(taskRunId, { runtimeTurnId, updatedAt: new Date().toISOString() });

const completeTaskRun = (taskRunId: string, input?: { nowIso?: string; result?: Record<string, unknown> | null; runtimeTurnId?: string | null }) =>
  Effect.gen(function* () {
    const nowIso = input?.nowIso ?? new Date().toISOString();
    const current = yield* getTaskRun(taskRunId);
    if (!current) {
      return null;
    }
    return yield* updateTaskRun(taskRunId, {
      ...makeCompletionPatch(nowIso),
      runtimeTurnId: input?.runtimeTurnId === undefined ? current.runtimeTurnId : input.runtimeTurnId,
      resultJson: input?.result ? encodeJson(jsonRecordSchema, input.result) : null,
      heartbeatAt: nowIso,
    });
  });

const failTaskRun = (
  taskRunId: string,
  input: {
    nowIso?: string;
    error?: Record<string, unknown> | null;
    runtimeTurnId?: string | null;
    nextRetryAt?: string | null;
  }
) =>
  Effect.gen(function* () {
    const nowIso = input.nowIso ?? new Date().toISOString();
    const current = yield* getTaskRun(taskRunId);
    if (!current) {
      return null;
    }
    return yield* updateTaskRun(taskRunId, {
      ...makeFailurePatch({
        attempt: current.attempt,
        maxAttempts: current.maxAttempts,
        nowIso,
        nextRetryAt: input.nextRetryAt ?? null,
      }),
      runtimeTurnId: input.runtimeTurnId === undefined ? current.runtimeTurnId : input.runtimeTurnId,
      errorJson: input.error ? encodeJson(jsonRecordSchema, input.error) : null,
      heartbeatAt: nowIso,
    });
  });

const cancelTaskRun = (taskRunId: string, nowIso = new Date().toISOString()) =>
  Effect.gen(function* () {
    const current = yield* getTaskRun(taskRunId);
    if (!(current && isCancellableDurableRun(current.status))) {
      return null;
    }
    return yield* updateTaskRun(taskRunId, makeCancellationPatch(nowIso));
  });

export {
  attachTaskRunRuntimeTurn,
  cancelTaskRun,
  claimTaskRun,
  completeTaskRun,
  createTaskRun,
  failTaskRun,
  getTaskRun,
  getTaskRunByScheduleAndScheduledFor,
  heartbeatTaskRun,
  listClaimableTaskRuns,
  listTaskRunsBySchedule,
  startTaskRun,
  updateTaskRun,
};
