import { runtimeExecutionSourceSchema as executionSourceSchema, runtimeTurnStatusSchema } from "@neobuni/contracts";
import { makeRuntimeTurn } from "@neobuni/core";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { many, oneMap, write } from "../repo-helpers";
import { runtimeTurnsTable } from "../schema";
import { decodeValue, encodeJson, jsonRecordSchema, nullableJsonRecordSchema, parseJson } from "../schema-codec";
import { failRuntimeSpan, listRuntimeSpansByTurn } from "./runtime-spans";

const createRuntimeTurnRecord = makeRuntimeTurn();
const memoryRecallStrategySchema = Schema.Literals(["pre_recall", "tool_fallback", "skip"]);
const nullableRecallSchema = Schema.NullOr(memoryRecallStrategySchema);

interface TurnInput {
  hadToolFailures?: boolean;
  hadToolRecall?: boolean;
  memoryCount?: number;
  memoryRecallStrategy?: "pre_recall" | "tool_fallback" | "skip" | null;
  preRecallCount?: number;
  primaryStance?: string | null;
  protectiveLevel?: number | null;
  toolCallCount?: number;
}

const toRuntimeTurn = (row: typeof runtimeTurnsTable.$inferSelect) => {
  const { executionSource, status, memoryRecallStrategy, hadToolFailures, hadToolRecall, errorJson, ...rest } = row;
  return {
    ...rest,
    executionSource: decodeValue(executionSourceSchema, executionSource),
    status: decodeValue(runtimeTurnStatusSchema, status),
    memoryRecallStrategy: decodeValue(nullableRecallSchema, memoryRecallStrategy),
    hadToolFailures: hadToolFailures === 1,
    hadToolRecall: hadToolRecall === 1,
    errorJson: parseJson(nullableJsonRecordSchema, errorJson, null),
  };
};

const flag = (value: boolean | undefined, current: boolean) => ((value === undefined ? current : value) ? 1 : 0);

const lifecycleFields = (existing: ReturnType<typeof toRuntimeTurn>, endedAt: string, input: TurnInput) => ({
  protectiveLevel: input.protectiveLevel ?? existing.protectiveLevel,
  primaryStance: input.primaryStance ?? existing.primaryStance,
  memoryCount: input.memoryCount ?? existing.memoryCount,
  memoryRecallStrategy: input.memoryRecallStrategy ?? existing.memoryRecallStrategy,
  preRecallCount: input.preRecallCount ?? existing.preRecallCount,
  toolCallCount: input.toolCallCount ?? existing.toolCallCount,
  hadToolFailures: flag(input.hadToolFailures, existing.hadToolFailures),
  hadToolRecall: flag(input.hadToolRecall, existing.hadToolRecall),
  endedAt,
  durationMs: Math.max(0, new Date(endedAt).getTime() - new Date(existing.startedAt).getTime()),
});

export const createRuntimeTurn = (input: {
  profileId: string;
  conversationId?: string | null;
  providerKey: string;
  modelKey: string;
  executionSource?: "chat" | "task_run";
  taskRunId?: string | null;
}) =>
  Effect.gen(function* () {
    const record = createRuntimeTurnRecord(input);
    yield* write("createRuntimeTurn", (db) => db.insert(runtimeTurnsTable).values(record));
    return toRuntimeTurn(record);
  });

export const getRuntimeTurn = (turnId: string) =>
  oneMap("getRuntimeTurn", (db) => db.select().from(runtimeTurnsTable).where(eq(runtimeTurnsTable.id, turnId)).limit(1), toRuntimeTurn);

export const listRuntimeTurnsByConversation = (profileId: string, conversationId: string) =>
  many(
    "listRuntimeTurnsByConversation",
    (db) => db.query.runtimeTurnsTable.findMany({ where: { profileId, conversationId }, orderBy: { createdAt: "desc" } }),
    toRuntimeTurn
  );

export const listRecentRuntimeTurns = (profileId: string, input?: { statuses?: Array<"running" | "completed" | "failed" | "aborted">; limit?: number }) =>
  many(
    "listRecentRuntimeTurns",
    (db) => {
      const query = db
        .select()
        .from(runtimeTurnsTable)
        .where(
          and(
            eq(runtimeTurnsTable.profileId, profileId),
            ...(input?.statuses && input.statuses.length > 0 ? [inArray(runtimeTurnsTable.status, input.statuses)] : [])
          )
        )
        .orderBy(desc(runtimeTurnsTable.createdAt), desc(runtimeTurnsTable.startedAt));
      return input?.limit === undefined ? query : query.limit(input.limit);
    },
    toRuntimeTurn
  );

export const listRunningRuntimeTurns = () =>
  many(
    "listRunningRuntimeTurns",
    (db) =>
      db
        .select()
        .from(runtimeTurnsTable)
        .where(eq(runtimeTurnsTable.status, "running"))
        .orderBy(asc(runtimeTurnsTable.createdAt), asc(runtimeTurnsTable.startedAt)),
    toRuntimeTurn
  );

export const updateRuntimeTurn = (turnId: string, patch: Partial<typeof runtimeTurnsTable.$inferInsert>) =>
  oneMap("updateRuntimeTurn", (db) => db.update(runtimeTurnsTable).set(patch).where(eq(runtimeTurnsTable.id, turnId)).returning(), toRuntimeTurn);

export const attachRuntimeTurnMessages = (turnId: string, input: { requestMessageId?: string | null; responseMessageId?: string | null }) =>
  updateRuntimeTurn(turnId, {
    updatedAt: new Date().toISOString(),
    ...(input.requestMessageId === undefined ? {} : { requestMessageId: input.requestMessageId }),
    ...(input.responseMessageId === undefined ? {} : { responseMessageId: input.responseMessageId }),
  });

export const completeRuntimeTurn = (turnId: string, input: TurnInput) =>
  Effect.gen(function* () {
    const existing = yield* getRuntimeTurn(turnId);
    if (!existing) {
      return null;
    }
    const endedAt = new Date().toISOString();
    return yield* updateRuntimeTurn(turnId, {
      ...lifecycleFields(existing, endedAt, input),
      status: "completed",
      updatedAt: endedAt,
    });
  });

export const failRuntimeTurn = (turnId: string, input: TurnInput & { errorCode: string; error?: Record<string, unknown> }) =>
  Effect.gen(function* () {
    const existing = yield* getRuntimeTurn(turnId);
    if (!existing) {
      return null;
    }
    const endedAt = new Date().toISOString();
    return yield* updateRuntimeTurn(turnId, {
      ...lifecycleFields(existing, endedAt, input),
      status: "failed",
      errorCode: input.errorCode,
      errorJson: encodeJson(jsonRecordSchema, input.error ?? {}),
      updatedAt: endedAt,
    });
  });

export const abortRuntimeTurn = (turnId: string, input?: TurnInput & { error?: Record<string, unknown> }) =>
  Effect.gen(function* () {
    const existing = yield* getRuntimeTurn(turnId);
    if (!existing) {
      return null;
    }
    const endedAt = new Date().toISOString();
    return yield* updateRuntimeTurn(turnId, {
      ...lifecycleFields(existing, endedAt, input ?? {}),
      status: "aborted",
      errorCode: "aborted",
      errorJson: input?.error ? encodeJson(jsonRecordSchema, input.error) : existing.errorJson ? encodeJson(jsonRecordSchema, existing.errorJson) : null,
      updatedAt: endedAt,
    });
  });

export const cleanupRunningRuntimeTurns = (input?: { status?: "aborted" | "failed"; reason?: string; errorCode?: string }) =>
  Effect.gen(function* () {
    const status = input?.status ?? "aborted";
    const reason = input?.reason ?? "runtime_recovery_cleanup";
    const errorCode = input?.errorCode ?? (status === "failed" ? "runtime_turn_recovered" : "aborted");
    const runningTurns = yield* listRunningRuntimeTurns();
    let cleanedSpanCount = 0;
    const cleanedTurnIds: string[] = [];
    for (const turn of runningTurns) {
      const spans = yield* listRuntimeSpansByTurn(turn.id);
      for (const span of spans.filter((span) => span.status === "running")) {
        yield* failRuntimeSpan(span.id, {
          cleanup: true,
          reason,
          turnStatus: status,
          turnId: turn.id,
          stage: span.stage,
          errorCode,
        });
        cleanedSpanCount += 1;
      }
      const cleanupError = {
        cleanup: true,
        reason,
        recoveredFromStatus: "running",
        recoveredAt: new Date().toISOString(),
        turnId: turn.id,
        conversationId: turn.conversationId,
        providerKey: turn.providerKey,
        modelKey: turn.modelKey,
      };
      if (status === "failed") {
        yield* failRuntimeTurn(turn.id, { errorCode, error: cleanupError });
      } else {
        yield* abortRuntimeTurn(turn.id, { error: cleanupError });
      }
      cleanedTurnIds.push(turn.id);
    }
    return { status, reason, turnCount: cleanedTurnIds.length, spanCount: cleanedSpanCount, turnIds: cleanedTurnIds };
  });
