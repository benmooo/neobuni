import { makeMemoryConflict } from "@neobuni/core";
import { and, desc, eq, isNull } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { runQuery, runQueryFirstMap, runWrite } from "../repo-helpers";
import { memoryConflictsTable } from "../schema";
import { decodeValue, encodeJson, jsonRecordSchema, nullableJsonRecordSchema, parseJson } from "../schema-codec";

const createMemoryConflictRecord = makeMemoryConflict();
const memoryConflictStatusSchema = Schema.Literals(["open", "resolved", "cancelled"]);
const memoryConflictOperationSchema = Schema.Literals(["save", "update"]);
const memoryConflictKindSchema = Schema.Literals(["semantic_overlap", "task_overlap"]);
const proposedMemorySchema = Schema.Struct({
  content: Schema.String,
  importance: Schema.Number,
  keywords: Schema.mutable(Schema.Array(Schema.String)),
  memoryClass: Schema.Literals(["episodic", "semantic", "task"]),
  status: Schema.Literals(["active", "done", "superseded", "archived"]),
  type: Schema.Literals(["event", "thought", "preference", "fact", "task"]),
  unresolved: Schema.Boolean,
});
const nullableProposalSchema = Schema.NullOr(proposedMemorySchema);

type MemoryConflictStatus = "open" | "resolved" | "cancelled";
type MemoryConflictOperation = "save" | "update";
type MemoryConflictKind = "semantic_overlap" | "task_overlap";

interface ProposedMemory {
  content: string;
  importance: number;
  keywords: string[];
  memoryClass: "episodic" | "semantic" | "task";
  status: "active" | "done" | "superseded" | "archived";
  type: "event" | "thought" | "preference" | "fact" | "task";
  unresolved: boolean;
}

const toMemoryConflict = (row: typeof memoryConflictsTable.$inferSelect) => ({
  id: row.id,
  profileId: row.profileId,
  conversationId: row.conversationId,
  turnId: row.turnId,
  operation: decodeValue(memoryConflictOperationSchema, row.operation),
  kind: decodeValue(memoryConflictKindSchema, row.conflictKind),
  status: decodeValue(memoryConflictStatusSchema, row.status),
  reason: row.reason,
  existingMemoryId: row.existingMemoryId,
  subjectMemoryId: row.subjectMemoryId,
  proposedMemory: parseJson(nullableProposalSchema, row.proposalJson, null),
  resolution: parseJson(nullableJsonRecordSchema, row.resolutionJson, null),
  resolvedAt: row.resolvedAt,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

const createMemoryConflict = (input: {
  profileId: string;
  conversationId?: string | null;
  turnId?: string | null;
  operation: MemoryConflictOperation;
  kind: MemoryConflictKind;
  reason: string;
  existingMemoryId: string;
  subjectMemoryId?: string | null;
  proposedMemory: ProposedMemory;
}) =>
  Effect.gen(function* () {
    const proposalJson = encodeJson(proposedMemorySchema, input.proposedMemory);
    const record = {
      ...createMemoryConflictRecord({
        profileId: input.profileId,
        conversationId: input.conversationId ?? null,
        turnId: input.turnId ?? null,
        operation: input.operation,
        conflictKind: input.kind,
        reason: input.reason,
        existingMemoryId: input.existingMemoryId,
        subjectMemoryId: input.subjectMemoryId ?? null,
        proposalJson,
      }),
      proposalJson,
    };
    yield* runWrite("createMemoryConflict", (db) => db.insert(memoryConflictsTable).values(record));
    return toMemoryConflict(record);
  });

const findMatchingOpenMemoryConflict = (input: {
  profileId: string;
  operation: MemoryConflictOperation;
  existingMemoryId: string;
  subjectMemoryId?: string | null;
  proposedMemory: ProposedMemory;
}) =>
  runQuery("findMatchingOpenMemoryConflict", (db) =>
    db
      .select()
      .from(memoryConflictsTable)
      .where(
        and(
          eq(memoryConflictsTable.profileId, input.profileId),
          eq(memoryConflictsTable.status, "open"),
          eq(memoryConflictsTable.operation, input.operation),
          eq(memoryConflictsTable.existingMemoryId, input.existingMemoryId),
          input.subjectMemoryId === null || input.subjectMemoryId === undefined
            ? isNull(memoryConflictsTable.subjectMemoryId)
            : eq(memoryConflictsTable.subjectMemoryId, input.subjectMemoryId)
        )
      )
      .orderBy(desc(memoryConflictsTable.createdAt))
  ).pipe(
    Effect.map((rows) => {
      const proposalJson = encodeJson(proposedMemorySchema, input.proposedMemory);
      const match = rows.find((row) => row.proposalJson === proposalJson);
      return match ? toMemoryConflict(match) : null;
    })
  );

const getMemoryConflict = (conflictId: string) =>
  runQueryFirstMap(
    "getMemoryConflict",
    (db) => db.select().from(memoryConflictsTable).where(eq(memoryConflictsTable.id, conflictId)).limit(1),
    toMemoryConflict
  );

const updateMemoryConflict = (
  conflictId: string,
  patch: Partial<{
    status: MemoryConflictStatus;
    resolution: Record<string, unknown> | null;
    resolvedAt: string | null;
  }>
) =>
  runQueryFirstMap(
    "updateMemoryConflict",
    (db) =>
      db
        .update(memoryConflictsTable)
        .set({
          status: patch.status,
          resolutionJson: patch.resolution === undefined ? undefined : patch.resolution === null ? null : encodeJson(jsonRecordSchema, patch.resolution),
          resolvedAt: patch.resolvedAt,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(memoryConflictsTable.id, conflictId))
        .returning(),
    toMemoryConflict
  );

export { createMemoryConflict, findMatchingOpenMemoryConflict, getMemoryConflict, updateMemoryConflict };
