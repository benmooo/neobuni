import {
  type ActionReceipt,
  type ActionRun,
  type ActionRunInput,
  actionReceiptSchema,
  actionRunCheckpointSchema,
  actionRunStatusSchema,
  actionRunInputSchema as inputSchema,
} from "@neobuni/contracts";
import { isClaimableDurableRun, makeCancellationPatch, makeClaimPatch, makeCompletionPatch, makeFailurePatch, makeStartPatch } from "@neobuni/core";
import { and, asc, eq, inArray, lte, or } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { many, oneMap, write } from "../repo-helpers";
import { actionRunsTable } from "../schema";
import { decodeValue, encodeJson, jsonRecordSchema, nullableJsonRecordSchema, parseJson } from "../schema-codec";

const nullableCheckpointSchema = Schema.NullOr(actionRunCheckpointSchema);
const nullableReceiptSchema = Schema.NullOr(actionReceiptSchema);
const withoutRetryAt = <T extends { nextRetryAt?: unknown }>(patch: T) => {
  const { nextRetryAt: _nextRetryAt, ...rest } = patch;
  return rest;
};
const defaultInput: ActionRunInput = {
  operation: "commitment_status_update",
  commitmentId: "invalid",
  expectedStatus: "open",
  nextStatus: "open",
};

const toActionRun = (row: typeof actionRunsTable.$inferSelect): ActionRun => {
  const { status, inputJson, checkpointJson, receiptJson, resultJson, errorJson, ...rest } = row;
  return {
    ...rest,
    status: decodeValue(actionRunStatusSchema, status),
    input: parseJson(inputSchema, inputJson, defaultInput),
    checkpoint: parseJson(nullableCheckpointSchema, checkpointJson, null),
    receipt: parseJson(nullableReceiptSchema, receiptJson, null),
    result: parseJson(nullableJsonRecordSchema, resultJson, null),
    error: parseJson(nullableJsonRecordSchema, errorJson, null),
  };
};

const createActionRun = (input: {
  profileId: string;
  proposalId: string;
  authorizationId: string;
  input: ActionRunInput;
  maxAttempts?: number;
  idempotencyKey?: string;
  id?: string;
  createdAt?: string;
}) =>
  Effect.gen(function* () {
    const now = input.createdAt ?? new Date().toISOString();
    const id = input.id ?? crypto.randomUUID();
    const record = {
      id,
      profileId: input.profileId,
      proposalId: input.proposalId,
      authorizationId: input.authorizationId,
      idempotencyKey: input.idempotencyKey ?? `action-run:${id}`,
      status: "queued" as const,
      inputJson: encodeJson(inputSchema, input.input),
      attempt: 0,
      maxAttempts: input.maxAttempts ?? 1,
      leaseOwner: null,
      leaseExpiresAt: null,
      checkpointJson: encodeJson(actionRunCheckpointSchema, { phase: "queued", recordedAt: now, data: {} }),
      receiptJson: null,
      resultJson: null,
      errorJson: null,
      createdAt: now,
      startedAt: null,
      finishedAt: null,
      updatedAt: now,
    };
    yield* write("createActionRun", (db) => db.insert(actionRunsTable).values(record));
    return toActionRun(record);
  });

const getActionRun = (actionRunId: string) =>
  oneMap("getActionRun", (db) => db.select().from(actionRunsTable).where(eq(actionRunsTable.id, actionRunId)).limit(1), toActionRun);

const getActionRunByProposal = (proposalId: string) =>
  oneMap("getActionRunByProposal", (db) => db.select().from(actionRunsTable).where(eq(actionRunsTable.proposalId, proposalId)).limit(1), toActionRun);

const listClaimableActionRuns = (input: { nowIso: string; profileId?: string; limit: number }) =>
  many(
    "listClaimableActionRuns",
    (db) =>
      db
        .select()
        .from(actionRunsTable)
        .where(
          and(
            ...(input.profileId ? [eq(actionRunsTable.profileId, input.profileId)] : []),
            or(eq(actionRunsTable.status, "queued"), and(eq(actionRunsTable.status, "claimed"), lte(actionRunsTable.leaseExpiresAt, input.nowIso)))
          )
        )
        .orderBy(asc(actionRunsTable.createdAt))
        .limit(input.limit),
    toActionRun
  ).pipe(
    Effect.map((runs) =>
      runs.filter((run) => isClaimableDurableRun({ status: run.status, leaseExpiresAt: run.leaseExpiresAt, nextRetryAt: null, nowIso: input.nowIso }))
    )
  );

const claimActionRun = (input: { actionRunId: string; nowIso: string; leaseOwner: string; leaseExpiresAt: string }) =>
  oneMap(
    "claimActionRun",
    (db) =>
      db
        .update(actionRunsTable)
        .set({
          ...makeClaimPatch(input),
          checkpointJson: encodeJson(actionRunCheckpointSchema, {
            phase: "claimed",
            recordedAt: input.nowIso,
            data: { leaseOwner: input.leaseOwner },
          }),
        })
        .where(
          and(
            eq(actionRunsTable.id, input.actionRunId),
            or(eq(actionRunsTable.status, "queued"), and(eq(actionRunsTable.status, "claimed"), lte(actionRunsTable.leaseExpiresAt, input.nowIso)))
          )
        )
        .returning(),
    toActionRun
  );

const startActionRun = (actionRunId: string, nowIso = new Date().toISOString()) =>
  Effect.gen(function* () {
    const current = yield* getActionRun(actionRunId);
    if (current?.status !== "claimed") {
      return null;
    }
    return yield* oneMap(
      "startActionRun",
      (db) =>
        db
          .update(actionRunsTable)
          .set({
            ...makeStartPatch({ attempt: current.attempt, nowIso }),
            startedAt: current.startedAt ?? nowIso,
            checkpointJson: encodeJson(actionRunCheckpointSchema, {
              phase: "running",
              recordedAt: nowIso,
              data: { attempt: current.attempt + 1 },
            }),
          })
          .where(and(eq(actionRunsTable.id, actionRunId), eq(actionRunsTable.status, "claimed")))
          .returning(),
      toActionRun
    );
  });

const completeActionRun = (actionRunId: string, result: Record<string, unknown>, receipt: ActionReceipt, nowIso = new Date().toISOString()) =>
  oneMap(
    "completeActionRun",
    (db) =>
      db
        .update(actionRunsTable)
        .set({
          ...withoutRetryAt(makeCompletionPatch(nowIso)),
          resultJson: encodeJson(jsonRecordSchema, result),
          receiptJson: encodeJson(actionReceiptSchema, receipt),
          checkpointJson: encodeJson(actionRunCheckpointSchema, {
            phase: "completed",
            recordedAt: nowIso,
            data: { receiptStatus: receipt.status },
          }),
        })
        .where(and(eq(actionRunsTable.id, actionRunId), eq(actionRunsTable.status, "running")))
        .returning(),
    toActionRun
  );

const failActionRun = (actionRunId: string, error: Record<string, unknown>, nowIso = new Date().toISOString()) =>
  Effect.gen(function* () {
    const current = yield* getActionRun(actionRunId);
    if (!current) {
      return null;
    }
    return yield* oneMap(
      "failActionRun",
      (db) =>
        db
          .update(actionRunsTable)
          .set({
            ...withoutRetryAt(makeFailurePatch({ attempt: current.attempt, maxAttempts: current.maxAttempts, nowIso, nextRetryAt: null })),
            errorJson: encodeJson(jsonRecordSchema, error),
            checkpointJson: encodeJson(actionRunCheckpointSchema, {
              phase: "failed",
              recordedAt: nowIso,
              data: { message: typeof error.message === "string" ? error.message : null },
            }),
          })
          .where(and(eq(actionRunsTable.id, actionRunId), inArray(actionRunsTable.status, ["claimed", "running"])))
          .returning(),
      toActionRun
    );
  });

const cancelActionRun = (actionRunId: string, nowIso = new Date().toISOString()) =>
  Effect.gen(function* () {
    const current = yield* getActionRun(actionRunId);
    if (!(current && ["queued", "claimed"].includes(current.status))) {
      return null;
    }
    return yield* oneMap(
      "cancelActionRun",
      (db) =>
        db
          .update(actionRunsTable)
          .set({
            ...makeCancellationPatch(nowIso),
            checkpointJson: encodeJson(actionRunCheckpointSchema, { phase: "cancelled", recordedAt: nowIso, data: {} }),
          })
          .where(and(eq(actionRunsTable.id, actionRunId), inArray(actionRunsTable.status, ["queued", "claimed"])))
          .returning(),
      toActionRun
    );
  });

const confirmActionRunReceipt = (actionRunId: string, nowIso = new Date().toISOString()) =>
  Effect.gen(function* () {
    const current = yield* getActionRun(actionRunId);
    if (current?.status !== "succeeded" || current.receipt?.status !== "external_unconfirmed") {
      return null;
    }
    const { receipt } = current;
    return yield* oneMap(
      "confirmActionRunReceipt",
      (db) =>
        db
          .update(actionRunsTable)
          .set({
            receiptJson: encodeJson(actionReceiptSchema, {
              ...receipt,
              status: "external_confirmed",
              confirmedAt: nowIso,
            }),
            checkpointJson: encodeJson(actionRunCheckpointSchema, {
              phase: "externally_confirmed",
              recordedAt: nowIso,
              data: { receiptKind: receipt.kind },
            }),
            updatedAt: nowIso,
          })
          .where(
            and(
              eq(actionRunsTable.id, actionRunId),
              eq(actionRunsTable.status, "succeeded"),
              eq(actionRunsTable.receiptJson, encodeJson(actionReceiptSchema, receipt))
            )
          )
          .returning(),
      toActionRun
    );
  });

export {
  cancelActionRun,
  claimActionRun,
  completeActionRun,
  confirmActionRunReceipt,
  createActionRun,
  failActionRun,
  getActionRun,
  getActionRunByProposal,
  listClaimableActionRuns,
  startActionRun,
};
