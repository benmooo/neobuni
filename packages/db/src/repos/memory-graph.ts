import { and, desc, eq, inArray, like, or } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { runQueryFirstMap, runQueryMap, runWrite } from "../repo-helpers";
import { memoryGraphEdgesTable, memoryGraphNodesTable, memoryGraphSourcesTable } from "../schema";
import { decodeValue, encodeJson, jsonRecordSchema, nullableJsonRecordSchema, parseJson } from "../schema-codec";

type MemoryGraphNodeKind = "topic" | "entity" | "event" | "task";
type MemoryGraphSourceType = "message" | "memory" | "knowledge_chunk" | "manual";
type MemoryGraphTargetKind = "node" | "edge";

const nodeKindSchema = Schema.Literals(["topic", "entity", "event", "task"]);
const sourceTypeSchema = Schema.Literals(["message", "memory", "knowledge_chunk", "manual"]);
const targetKindSchema = Schema.Literals(["node", "edge"]);
const now = () => new Date().toISOString();
const normalizeCanonicalName = (value: string) => value.trim().toLowerCase();

const toNode = (row: typeof memoryGraphNodesTable.$inferSelect) => {
  const { kind, payloadJson, ...rest } = row;
  return {
    ...rest,
    kind: decodeValue(nodeKindSchema, kind),
    payload: parseJson(nullableJsonRecordSchema, payloadJson, null),
  };
};

const toEdge = (row: typeof memoryGraphEdgesTable.$inferSelect) => {
  const { sourceType, ...rest } = row;
  return { ...rest, sourceType: decodeValue(sourceTypeSchema, sourceType) };
};

const toSource = (row: typeof memoryGraphSourcesTable.$inferSelect) => {
  const { targetKind, sourceType, ...rest } = row;
  return {
    ...rest,
    targetKind: decodeValue(targetKindSchema, targetKind),
    sourceType: decodeValue(sourceTypeSchema, sourceType),
  };
};

const findMemoryGraphNodeByCanonicalName = (profileId: string, kind: MemoryGraphNodeKind, canonicalName: string) =>
  runQueryFirstMap(
    "findMemoryGraphNodeByCanonicalName",
    (db) =>
      db
        .select()
        .from(memoryGraphNodesTable)
        .where(
          and(
            eq(memoryGraphNodesTable.profileId, profileId),
            eq(memoryGraphNodesTable.kind, kind),
            eq(memoryGraphNodesTable.canonicalName, normalizeCanonicalName(canonicalName))
          )
        )
        .limit(1),
    toNode
  );

const upsertMemoryGraphNode = (
  profileId: string,
  input: {
    kind: MemoryGraphNodeKind;
    canonicalName: string;
    summary: string;
    status?: string;
    payload?: Record<string, unknown> | null;
  }
) =>
  Effect.gen(function* () {
    const existing = yield* findMemoryGraphNodeByCanonicalName(profileId, input.kind, input.canonicalName);
    const timestamp = now();
    const payloadJson = input.payload ? encodeJson(jsonRecordSchema, input.payload) : null;
    if (existing) {
      yield* runWrite("upsertMemoryGraphNode", (db) =>
        db
          .update(memoryGraphNodesTable)
          .set({
            summary: input.summary,
            status: input.status ?? existing.status,
            payloadJson,
            updatedAt: timestamp,
          })
          .where(eq(memoryGraphNodesTable.id, existing.id))
      );
      return {
        ...existing,
        summary: input.summary,
        status: input.status ?? existing.status,
        payload: input.payload ?? null,
        updatedAt: timestamp,
      };
    }
    const record = {
      id: crypto.randomUUID(),
      profileId,
      kind: input.kind,
      canonicalName: normalizeCanonicalName(input.canonicalName),
      summary: input.summary,
      status: input.status ?? "active",
      payloadJson,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    yield* runWrite("upsertMemoryGraphNode", (db) => db.insert(memoryGraphNodesTable).values(record));
    return toNode(record);
  });

const upsertMemoryGraphEdge = (
  profileId: string,
  input: {
    fromNodeId: string;
    relationType: string;
    toNodeId: string;
    weight?: number;
    sourceType: MemoryGraphSourceType;
    sourceId: string;
    validFromTs?: string | null;
    validToTs?: string | null;
  }
) =>
  Effect.gen(function* () {
    const existing = yield* runQueryFirstMap(
      "upsertMemoryGraphEdge",
      (db) =>
        db
          .select()
          .from(memoryGraphEdgesTable)
          .where(
            and(
              eq(memoryGraphEdgesTable.profileId, profileId),
              eq(memoryGraphEdgesTable.fromNodeId, input.fromNodeId),
              eq(memoryGraphEdgesTable.relationType, input.relationType),
              eq(memoryGraphEdgesTable.toNodeId, input.toNodeId),
              eq(memoryGraphEdgesTable.sourceType, input.sourceType),
              eq(memoryGraphEdgesTable.sourceId, input.sourceId)
            )
          )
          .limit(1),
      (row) => row
    );
    const timestamp = now();
    if (existing) {
      const next = {
        weight: input.weight ?? existing.weight,
        validFromTs: input.validFromTs ?? existing.validFromTs,
        validToTs: input.validToTs ?? existing.validToTs,
        updatedAt: timestamp,
      };
      yield* runWrite("upsertMemoryGraphEdge", (db) => db.update(memoryGraphEdgesTable).set(next).where(eq(memoryGraphEdgesTable.id, existing.id)));
      return toEdge({ ...existing, ...next });
    }
    const record = {
      id: crypto.randomUUID(),
      profileId,
      fromNodeId: input.fromNodeId,
      relationType: input.relationType,
      toNodeId: input.toNodeId,
      weight: input.weight ?? 1,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      validFromTs: input.validFromTs ?? null,
      validToTs: input.validToTs ?? null,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    yield* runWrite("upsertMemoryGraphEdge", (db) => db.insert(memoryGraphEdgesTable).values(record));
    return toEdge(record);
  });

const createMemoryGraphSource = (
  profileId: string,
  input: {
    targetKind: MemoryGraphTargetKind;
    targetId: string;
    sourceType: MemoryGraphSourceType;
    sourceId: string;
    evidenceText: string;
    confidence?: number;
  }
) =>
  Effect.gen(function* () {
    const existing = yield* runQueryFirstMap(
      "createMemoryGraphSource",
      (db) =>
        db
          .select()
          .from(memoryGraphSourcesTable)
          .where(
            and(
              eq(memoryGraphSourcesTable.profileId, profileId),
              eq(memoryGraphSourcesTable.targetKind, input.targetKind),
              eq(memoryGraphSourcesTable.targetId, input.targetId),
              eq(memoryGraphSourcesTable.sourceType, input.sourceType),
              eq(memoryGraphSourcesTable.sourceId, input.sourceId),
              eq(memoryGraphSourcesTable.evidenceText, input.evidenceText)
            )
          )
          .limit(1),
      toSource
    );
    if (existing) {
      return existing;
    }
    const record = {
      id: crypto.randomUUID(),
      profileId,
      targetKind: input.targetKind,
      targetId: input.targetId,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      evidenceText: input.evidenceText,
      confidence: input.confidence ?? 0.6,
      createdAt: now(),
    };
    yield* runWrite("createMemoryGraphSource", (db) => db.insert(memoryGraphSourcesTable).values(record));
    return toSource(record);
  });

const scoreNodeMatch = (node: ReturnType<typeof toNode>, terms: string[]) => {
  const canonical = normalizeCanonicalName(node.canonicalName);
  const summary = node.summary.toLowerCase();
  return terms.reduce((best, term) => {
    if (canonical === term) {
      return Math.max(best, 1);
    }
    if (canonical.includes(term)) {
      return Math.max(best, 0.88);
    }
    if (summary.includes(term)) {
      return Math.max(best, 0.62);
    }
    return best;
  }, 0);
};

const searchMemoryGraphNodes = (profileId: string, input: { terms: readonly string[]; limit: number }) =>
  Effect.gen(function* () {
    const terms = Array.from(new Set(input.terms.map(normalizeCanonicalName).filter((term) => term.length > 0)));
    if (terms.length === 0) {
      return [];
    }
    const filter = or(...terms.flatMap((term) => [like(memoryGraphNodesTable.canonicalName, `%${term}%`), like(memoryGraphNodesTable.summary, `%${term}%`)]));
    const nodes = yield* runQueryMap(
      "searchMemoryGraphNodes",
      (db) =>
        db
          .select()
          .from(memoryGraphNodesTable)
          .where(and(eq(memoryGraphNodesTable.profileId, profileId), filter))
          .orderBy(desc(memoryGraphNodesTable.updatedAt)),
      toNode
    );
    return nodes
      .map((node) => ({ ...node, matchScore: scoreNodeMatch(node, terms) }))
      .filter((node) => node.matchScore > 0)
      .sort((left, right) => right.matchScore - left.matchScore)
      .slice(0, input.limit);
  });

const getMemoryGraphNodesByIds = (ids: string[]) =>
  ids.length === 0
    ? Effect.succeed([])
    : runQueryMap("getMemoryGraphNodesByIds", (db) => db.select().from(memoryGraphNodesTable).where(inArray(memoryGraphNodesTable.id, ids)), toNode);

const listMemoryGraphEdgesForNodeIds = (profileId: string, input: { nodeIds: readonly string[]; relationTypes?: readonly string[]; limit: number }) =>
  input.nodeIds.length === 0
    ? Effect.succeed([])
    : runQueryMap(
        "listMemoryGraphEdgesForNodeIds",
        (db) =>
          db
            .select()
            .from(memoryGraphEdgesTable)
            .where(
              and(
                eq(memoryGraphEdgesTable.profileId, profileId),
                or(inArray(memoryGraphEdgesTable.fromNodeId, [...input.nodeIds]), inArray(memoryGraphEdgesTable.toNodeId, [...input.nodeIds])),
                ...(input.relationTypes && input.relationTypes.length > 0 ? [inArray(memoryGraphEdgesTable.relationType, [...input.relationTypes])] : [])
              )
            )
            .orderBy(desc(memoryGraphEdgesTable.weight))
            .limit(input.limit),
        toEdge
      );

const listMemoryGraphSourcesForTargetIds = (profileId: string, targetKind: MemoryGraphTargetKind, targetIds: string[]) =>
  targetIds.length === 0
    ? Effect.succeed([])
    : runQueryMap(
        "listMemoryGraphSourcesForTargetIds",
        (db) =>
          db
            .select()
            .from(memoryGraphSourcesTable)
            .where(
              and(
                eq(memoryGraphSourcesTable.profileId, profileId),
                eq(memoryGraphSourcesTable.targetKind, targetKind),
                inArray(memoryGraphSourcesTable.targetId, targetIds)
              )
            )
            .orderBy(desc(memoryGraphSourcesTable.createdAt)),
        toSource
      );

export type { MemoryGraphNodeKind, MemoryGraphSourceType, MemoryGraphTargetKind };
export {
  createMemoryGraphSource,
  findMemoryGraphNodeByCanonicalName,
  getMemoryGraphNodesByIds,
  listMemoryGraphEdgesForNodeIds,
  listMemoryGraphSourcesForTargetIds,
  searchMemoryGraphNodes,
  upsertMemoryGraphEdge,
  upsertMemoryGraphNode,
};
