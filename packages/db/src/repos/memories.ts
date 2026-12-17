import {
  type MemoryClass,
  type MemorySourceKind,
  type MemoryStatus,
  type MemoryType,
  memoryClassSchema,
  memorySourceKindSchema,
  memoryStatusSchema,
  memoryTypeSchema,
} from "@neobuni/contracts";
import { makeMemory } from "@neobuni/core";
import { and, desc, eq, inArray, like, or } from "drizzle-orm";
import { Effect } from "effect";

import { allWhere, deleteWhere, firstById, insertOne, many, updateWhere } from "../repo-helpers";
import { memoriesTable } from "../schema";
import { decodeValue, encodeJson, jsonStringArraySchema, parseJson } from "../schema-codec";

const createMemoryRecord = makeMemory();

const toMemory = (row: typeof memoriesTable.$inferSelect) => {
  const { embeddingVersion: _embeddingVersion, keywordsJson, type, memoryClass, status, sourceKind, unresolved, ...rest } = row;
  return {
    ...rest,
    type: decodeValue(memoryTypeSchema, type),
    memoryClass: decodeValue(memoryClassSchema, memoryClass),
    status: decodeValue(memoryStatusSchema, status),
    keywords: parseJson(jsonStringArraySchema, keywordsJson, []),
    sourceKind: decodeValue(memorySourceKindSchema, sourceKind),
    unresolved: unresolved === 1,
  };
};

const statuses = (value: MemoryStatus | MemoryStatus[] | undefined) =>
  value === undefined ? [] : [inArray(memoriesTable.status, Array.isArray(value) ? value : [value])];

const listMemories = (profileId: string, opts?: { type?: MemoryType; unresolved?: boolean; status?: MemoryStatus | MemoryStatus[] }) =>
  allWhere(
    "listMemories",
    memoriesTable,
    and(
      eq(memoriesTable.profileId, profileId),
      ...(opts?.type ? [eq(memoriesTable.type, opts.type)] : []),
      ...statuses(opts?.status),
      ...(opts?.unresolved === undefined ? [] : [eq(memoriesTable.unresolved, opts.unresolved ? 1 : 0)])
    ),
    toMemory
  ).pipe(Effect.map((rows) => [...rows].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))));

const createMemory = (
  profileId: string,
  input: {
    content: string;
    type: MemoryType;
    keywords: string[];
    importance: number;
    sourceStartTs: string | null;
    sourceEndTs: string | null;
    unresolved: boolean;
    conversationId?: string | null;
    episodeId?: string | null;
    memoryClass?: MemoryClass;
    status?: MemoryStatus;
    sourceKind?: MemorySourceKind;
  }
) => {
  const record = createMemoryRecord({
    profileId,
    conversationId: input.conversationId ?? null,
    episodeId: input.episodeId ?? null,
    content: input.content,
    type: input.type,
    keywords: input.keywords,
    importance: input.importance,
    sourceStartTs: input.sourceStartTs,
    sourceEndTs: input.sourceEndTs,
    unresolved: input.unresolved,
    memoryClass: input.memoryClass ?? (input.type === "task" ? "task" : input.type === "fact" || input.type === "preference" ? "semantic" : "episodic"),
    status: input.status ?? "active",
    sourceKind: input.sourceKind ?? "manual",
  });
  return insertOne("createMemory", memoriesTable, { ...record, keywordsJson: encodeJson(jsonStringArraySchema, input.keywords) }, toMemory);
};

const getMemory = (id: string) => firstById("getMemory", memoriesTable, id, toMemory);

const getMemoriesByIdsWithStatuses = (ids: string[], opts?: { status?: MemoryStatus | MemoryStatus[] }) =>
  ids.length === 0
    ? Effect.succeed([])
    : allWhere("getMemoriesByIdsWithStatuses", memoriesTable, and(inArray(memoriesTable.id, ids), ...statuses(opts?.status)), toMemory);

const getMemoriesByIds = (ids: string[]) => (ids.length === 0 ? Effect.succeed([]) : getMemoriesByIdsWithStatuses(ids));

const updateMemory = (
  id: string,
  input: Partial<{
    content: string;
    type: MemoryType;
    keywords: string[];
    importance: number;
    sourceStartTs: string | null;
    sourceEndTs: string | null;
    unresolved: boolean;
    conversationId: string | null;
    episodeId: string | null;
    memoryClass: MemoryClass;
    status: MemoryStatus;
    sourceKind: MemorySourceKind;
  }>
) =>
  updateWhere(
    "updateMemory",
    memoriesTable,
    {
      ...(input.content === undefined ? {} : { content: input.content }),
      ...(input.type === undefined ? {} : { type: input.type }),
      ...(input.keywords === undefined ? {} : { keywordsJson: encodeJson(jsonStringArraySchema, input.keywords) }),
      ...(input.importance === undefined ? {} : { importance: input.importance }),
      ...(input.sourceStartTs === undefined ? {} : { sourceStartTs: input.sourceStartTs }),
      ...(input.sourceEndTs === undefined ? {} : { sourceEndTs: input.sourceEndTs }),
      ...(input.conversationId === undefined ? {} : { conversationId: input.conversationId }),
      ...(input.episodeId === undefined ? {} : { episodeId: input.episodeId }),
      ...(input.memoryClass === undefined ? {} : { memoryClass: input.memoryClass }),
      ...(input.status === undefined ? {} : { status: input.status }),
      ...(input.sourceKind === undefined ? {} : { sourceKind: input.sourceKind }),
      ...(input.unresolved === undefined ? {} : { unresolved: input.unresolved ? 1 : 0 }),
      updatedAt: new Date().toISOString(),
    },
    eq(memoriesTable.id, id),
    toMemory
  );

const deleteMemory = (id: string) => deleteWhere("deleteMemory", memoriesTable, eq(memoriesTable.id, id));

const searchMemoriesByText = (profileId: string, query: string) => {
  const pattern = `%${query}%`;
  return many(
    "searchMemoriesByText",
    (db) =>
      db
        .select()
        .from(memoriesTable)
        .where(and(eq(memoriesTable.profileId, profileId), or(like(memoriesTable.content, pattern), like(memoriesTable.keywordsJson, pattern))))
        .orderBy(desc(memoriesTable.updatedAt)),
    toMemory
  );
};

const listUnresolvedMemories = (profileId: string, limit: number) =>
  many(
    "listUnresolvedMemories",
    (db) =>
      db
        .select()
        .from(memoriesTable)
        .where(and(eq(memoriesTable.profileId, profileId), eq(memoriesTable.status, "active"), eq(memoriesTable.unresolved, 1)))
        .orderBy(desc(memoriesTable.updatedAt))
        .limit(limit),
    toMemory
  );

const listRecentMemories = (profileId: string, sinceDaysAgo: number, limit: number) =>
  Effect.gen(function* () {
    const since = new Date(Date.now() - sinceDaysAgo * 24 * 60 * 60 * 1000).toISOString();
    const rows = yield* allWhere(
      "listRecentMemories",
      memoriesTable,
      and(eq(memoriesTable.profileId, profileId), eq(memoriesTable.status, "active")),
      toMemory
    );
    return rows
      .filter((r) => r.createdAt >= since)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  });

export {
  createMemory,
  deleteMemory,
  getMemoriesByIds,
  getMemoriesByIdsWithStatuses,
  getMemory,
  listMemories,
  listRecentMemories,
  listUnresolvedMemories,
  searchMemoriesByText,
  updateMemory,
};
