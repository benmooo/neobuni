import { runtimeSpanStatusSchema } from "@neobuni/contracts";
import { makeRuntimeSpan } from "@neobuni/core";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { Effect } from "effect";

import { runQueryFirstMap, runQueryMap, runWrite } from "../repo-helpers";
import { runtimeSpansTable, runtimeTurnsTable } from "../schema";
import { decodeValue, encodeJson, jsonRecordSchema, nullableJsonRecordSchema, parseJson } from "../schema-codec";

const createRuntimeSpanRecord = makeRuntimeSpan();
const toRuntimeSpan = (row: typeof runtimeSpansTable.$inferSelect) => {
  const { status, inputJson, outputJson, errorJson, ...rest } = row;
  return {
    ...rest,
    status: decodeValue(runtimeSpanStatusSchema, status),
    input: parseJson(nullableJsonRecordSchema, inputJson, null),
    output: parseJson(nullableJsonRecordSchema, outputJson, null),
    error: parseJson(nullableJsonRecordSchema, errorJson, null),
  };
};

export const createRuntimeSpan = (input: {
  turnId: string;
  conversationId?: string | null;
  stage: string;
  seq: number;
  payload?: Record<string, unknown> | null;
}) =>
  Effect.gen(function* () {
    const payload = input.payload ?? null;
    const record = {
      ...createRuntimeSpanRecord({
        turnId: input.turnId,
        conversationId: input.conversationId,
        stage: input.stage,
        seq: input.seq,
        input: payload,
      }),
      inputJson: payload === null ? null : encodeJson(jsonRecordSchema, payload),
    };
    yield* runWrite("createRuntimeSpan", (db) => db.insert(runtimeSpansTable).values(record));
    return toRuntimeSpan(record);
  });

const finishRuntimeSpan = (
  operation: string,
  spanId: string,
  status: "completed" | "failed" | "skipped",
  output?: Record<string, unknown> | null,
  error?: Record<string, unknown> | null
) =>
  runQueryFirstMap(
    operation,
    async (db) => {
      const row = await db.query.runtimeSpansTable.findFirst({
        where: { id: spanId },
      });
      if (!row) {
        return [];
      }
      const endedAt = new Date().toISOString();
      return db
        .update(runtimeSpansTable)
        .set({
          status,
          endedAt,
          durationMs: Math.max(0, new Date(endedAt).getTime() - new Date(row.startedAt).getTime()),
          ...(output === undefined
            ? {}
            : {
                outputJson: output ? encodeJson(jsonRecordSchema, output) : null,
              }),
          ...(error === undefined
            ? {}
            : {
                errorJson: error ? encodeJson(jsonRecordSchema, error) : null,
              }),
        })
        .where(eq(runtimeSpansTable.id, spanId))
        .returning();
    },
    toRuntimeSpan
  );

export const completeRuntimeSpan = (spanId: string, output?: Record<string, unknown> | null) =>
  finishRuntimeSpan("completeRuntimeSpan", spanId, "completed", output ?? null, undefined);

export const failRuntimeSpan = (spanId: string, error?: Record<string, unknown> | null, output?: Record<string, unknown> | null) =>
  finishRuntimeSpan("failRuntimeSpan", spanId, "failed", output ?? null, error ?? null);

export const skipRuntimeSpan = (spanId: string, output?: Record<string, unknown> | null) =>
  finishRuntimeSpan("skipRuntimeSpan", spanId, "skipped", output ?? null, undefined);

export const listRuntimeSpansByTurn = (turnId: string) =>
  runQueryMap(
    "listRuntimeSpansByTurn",
    (db) =>
      db.select().from(runtimeSpansTable).where(eq(runtimeSpansTable.turnId, turnId)).orderBy(asc(runtimeSpansTable.seq), asc(runtimeSpansTable.startedAt)),
    toRuntimeSpan
  );

export const listRecentRuntimeSpans = (input: { profileId: string; statuses?: Array<"running" | "completed" | "failed" | "skipped">; limit?: number }) =>
  runQueryMap(
    "listRecentRuntimeSpans",
    (db) => {
      const query = db
        .select({ span: runtimeSpansTable })
        .from(runtimeSpansTable)
        .innerJoin(runtimeTurnsTable, eq(runtimeSpansTable.turnId, runtimeTurnsTable.id))
        .where(
          and(
            eq(runtimeTurnsTable.profileId, input.profileId),
            ...(input.statuses && input.statuses.length > 0 ? [inArray(runtimeSpansTable.status, input.statuses)] : [])
          )
        )
        .orderBy(desc(runtimeSpansTable.startedAt), desc(runtimeSpansTable.seq));
      return input.limit === undefined ? query : query.limit(input.limit);
    },
    (row) => toRuntimeSpan(row.span)
  );
