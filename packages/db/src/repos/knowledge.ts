import { knowledgeDocumentScopeSchema as scopeSchema, knowledgeDocumentTrustLevelSchema as trustLevelSchema } from "@neobuni/contracts";
import { and, desc, eq, inArray, isNull, like, or } from "drizzle-orm";
import { Effect } from "effect";

import { clientQuery as cq, many, oneMap, q, write } from "../repo-helpers";
import { knowledgeChunksTable, knowledgeDocumentsTable, knowledgeFactsTable } from "../schema";
import { decodeValue, encodeJson, jsonStringArraySchema, parseJson } from "../schema-codec";

type KnowledgeDocumentScope = "profile" | "global";
type KnowledgeDocumentTrustLevel = "imported" | "curated" | "system";
const now = () => new Date().toISOString();

const toDocument = (row: typeof knowledgeDocumentsTable.$inferSelect) => {
  const { scope, trustLevel, ...rest } = row;
  return { ...rest, scope: decodeValue(scopeSchema, scope), trustLevel: decodeValue(trustLevelSchema, trustLevel) };
};
const toChunk = (row: typeof knowledgeChunksTable.$inferSelect) => {
  const { keywordsJson, ...rest } = row;
  return { ...rest, keywords: parseJson(jsonStringArraySchema, keywordsJson, []) };
};
const toFact = (row: typeof knowledgeFactsTable.$inferSelect) => row;

const visibleWhere = (profileId: string) =>
  or(eq(knowledgeDocumentsTable.profileId, profileId), isNull(knowledgeDocumentsTable.profileId), eq(knowledgeDocumentsTable.scope, "global"));

const createKnowledgeDocument = (input: {
  profileId: string | null;
  scope?: KnowledgeDocumentScope;
  title: string;
  sourceType: string;
  sourceUri?: string | null;
  trustLevel?: KnowledgeDocumentTrustLevel;
  checksum?: string | null;
  status?: string;
}) =>
  Effect.gen(function* () {
    const timestamp = now();
    const record = {
      id: crypto.randomUUID(),
      profileId: input.profileId,
      scope: input.scope ?? "profile",
      title: input.title,
      sourceType: input.sourceType,
      sourceUri: input.sourceUri ?? null,
      trustLevel: input.trustLevel ?? "imported",
      checksum: input.checksum ?? null,
      status: input.status ?? "active",
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    yield* write("createKnowledgeDocument", (db) => db.insert(knowledgeDocumentsTable).values(record));
    return toDocument(record);
  });

const listKnowledgeDocumentsVisible = (profileId: string) =>
  q("listKnowledgeDocumentsVisible", async (db) => {
    const documents = await db.select().from(knowledgeDocumentsTable).where(visibleWhere(profileId)).orderBy(desc(knowledgeDocumentsTable.updatedAt));
    return Promise.all(
      documents.map(async (row) => {
        const document = toDocument(row);
        const [chunks, facts] = await Promise.all([
          db.select().from(knowledgeChunksTable).where(eq(knowledgeChunksTable.documentId, document.id)),
          db.select().from(knowledgeFactsTable).where(eq(knowledgeFactsTable.documentId, document.id)),
        ]);
        return { ...document, chunkCount: chunks.length, factCount: facts.length };
      })
    );
  });

const findKnowledgeDocumentByChecksum = (input: { checksum: string; profileId?: string | null }) =>
  oneMap(
    "findKnowledgeDocumentByChecksum",
    (db) => {
      const filters = [
        eq(knowledgeDocumentsTable.checksum, input.checksum),
        input.profileId === undefined
          ? undefined
          : input.profileId === null
            ? isNull(knowledgeDocumentsTable.profileId)
            : eq(knowledgeDocumentsTable.profileId, input.profileId),
      ].filter((value) => value !== undefined);
      return db
        .select()
        .from(knowledgeDocumentsTable)
        .where(and(...filters))
        .limit(1);
    },
    toDocument
  );

const createKnowledgeChunk = (input: { documentId: string; chunkIndex: number; content: string; keywords: readonly string[]; tokenCount: number }) =>
  Effect.gen(function* () {
    const timestamp = now();
    const record = {
      id: crypto.randomUUID(),
      documentId: input.documentId,
      chunkIndex: input.chunkIndex,
      content: input.content,
      keywordsJson: encodeJson(jsonStringArraySchema, input.keywords),
      tokenCount: input.tokenCount,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    yield* write("createKnowledgeChunk", (db) => db.insert(knowledgeChunksTable).values(record));
    return toChunk(record);
  });

const createKnowledgeFacts = (
  input: Array<{
    documentId: string;
    chunkId?: string | null;
    subject: string;
    predicate: string;
    object: string;
    confidence?: number;
  }>
) =>
  Effect.gen(function* () {
    if (input.length === 0) {
      return [];
    }
    const timestamp = now();
    const records = input.map((item) => ({
      id: crypto.randomUUID(),
      documentId: item.documentId,
      chunkId: item.chunkId ?? null,
      subject: item.subject,
      predicate: item.predicate,
      object: item.object,
      confidence: item.confidence ?? 0.7,
      createdAt: timestamp,
    }));
    yield* write("createKnowledgeFacts", (db) => db.insert(knowledgeFactsTable).values(records));
    return records.map(toFact);
  });

const upsertKnowledgeChunkFts = (input: { chunkId: string; content: string; keywords: readonly string[] }) =>
  cq("upsertKnowledgeChunkFts", async (client) => {
    await client.execute({ sql: "DELETE FROM fts_knowledge_chunks WHERE chunk_id = ?", args: [input.chunkId] });
    await client.execute({
      sql: "INSERT INTO fts_knowledge_chunks(chunk_id, content, keywords) VALUES (?, ?, ?)",
      args: [input.chunkId, input.content, input.keywords.join(" ")],
    });
  });

const getKnowledgeChunksByIds = (ids: string[]) =>
  ids.length === 0
    ? Effect.succeed([])
    : many(
        "getKnowledgeChunksByIds",
        (db) =>
          db
            .select({ chunk: knowledgeChunksTable, document: knowledgeDocumentsTable })
            .from(knowledgeChunksTable)
            .innerJoin(knowledgeDocumentsTable, eq(knowledgeChunksTable.documentId, knowledgeDocumentsTable.id))
            .where(inArray(knowledgeChunksTable.id, ids)),
        (row) => ({ ...toChunk(row.chunk), document: toDocument(row.document) })
      );

const getKnowledgeDocumentDetail = (profileId: string, documentId: string) =>
  q("getKnowledgeDocumentDetail", async (db) => {
    const row = await db
      .select()
      .from(knowledgeDocumentsTable)
      .where(eq(knowledgeDocumentsTable.id, documentId))
      .limit(1)
      .then((rows) => rows[0] ?? null);
    if (!row) {
      return null;
    }
    const document = toDocument(row);
    if (document.profileId !== profileId && document.profileId !== null && document.scope !== "global") {
      return null;
    }
    const [chunks, facts] = await Promise.all([
      db.select().from(knowledgeChunksTable).where(eq(knowledgeChunksTable.documentId, document.id)).orderBy(knowledgeChunksTable.chunkIndex),
      db.select().from(knowledgeFactsTable).where(eq(knowledgeFactsTable.documentId, document.id)).orderBy(desc(knowledgeFactsTable.confidence)),
    ]);
    return { ...document, chunkCount: chunks.length, factCount: facts.length, chunks: chunks.map(toChunk), facts: facts.map(toFact) };
  });

const listKnowledgeFactsByChunkIds = (chunkIds: string[]) =>
  chunkIds.length === 0
    ? Effect.succeed([])
    : many(
        "listKnowledgeFactsByChunkIds",
        (db) => db.select().from(knowledgeFactsTable).where(inArray(knowledgeFactsTable.chunkId, chunkIds)).orderBy(desc(knowledgeFactsTable.confidence)),
        toFact
      );

const searchKnowledgeChunkText = (query: string, limit: number) =>
  cq("searchKnowledgeChunkText", async (client) => {
    const normalized = query.trim();
    if (normalized.length === 0) {
      return [];
    }
    try {
      const result = await client.execute({
        sql: "SELECT chunk_id, bm25(fts_knowledge_chunks) AS rank FROM fts_knowledge_chunks WHERE fts_knowledge_chunks MATCH ? ORDER BY rank LIMIT ?",
        args: [normalized, limit],
      });
      return result.rows.map((row, index) => ({
        chunkId: String(row.chunk_id),
        score: 1 - (index / Math.max(result.rows.length, 1)) * 0.5,
      }));
    } catch {
      return [];
    }
  });

const deleteKnowledgeChunkFtsEntries = (chunkIds: string[]) =>
  cq("deleteKnowledgeChunkFtsEntries", async (client) => {
    await Promise.all(chunkIds.map((chunkId) => client.execute({ sql: "DELETE FROM fts_knowledge_chunks WHERE chunk_id = ?", args: [chunkId] })));
  });

const deleteKnowledgeDocument = (documentId: string) =>
  write("deleteKnowledgeDocument", (db) => db.delete(knowledgeDocumentsTable).where(eq(knowledgeDocumentsTable.id, documentId)));

const searchKnowledgeChunkTextFallback = (input: { profileId: string; query: string; keywords: string[]; limit: number }) =>
  Effect.gen(function* () {
    const patterns = Array.from(new Set([input.query.trim(), ...input.keywords].filter((value) => value.length > 0)));
    if (patterns.length === 0) {
      return [];
    }
    const rows = yield* q("searchKnowledgeChunkTextFallback", (db) =>
      db
        .select({ chunk: knowledgeChunksTable, document: knowledgeDocumentsTable })
        .from(knowledgeChunksTable)
        .innerJoin(knowledgeDocumentsTable, eq(knowledgeChunksTable.documentId, knowledgeDocumentsTable.id))
        .where(
          and(
            or(...patterns.flatMap((pattern) => [like(knowledgeChunksTable.content, `%${pattern}%`), like(knowledgeChunksTable.keywordsJson, `%${pattern}%`)])),
            visibleWhere(input.profileId)
          )
        )
        .orderBy(desc(knowledgeChunksTable.updatedAt))
    );
    return rows
      .map((row) => ({
        chunkId: row.chunk.id,
        score: patterns.reduce((score, pattern) => {
          if (row.chunk.content.includes(pattern)) {
            return Math.max(score, 0.6);
          }
          if (row.chunk.keywordsJson.includes(pattern)) {
            return Math.max(score, 0.72);
          }
          return score;
        }, 0),
      }))
      .filter((row) => row.score > 0)
      .slice(0, input.limit);
  });

const searchKnowledgeFacts = (input: { profileId: string; terms: string[]; limit: number }) =>
  Effect.gen(function* () {
    const terms = Array.from(new Set(input.terms.map((term) => term.trim()).filter(Boolean)));
    if (terms.length === 0) {
      return [];
    }
    const rows = yield* q("searchKnowledgeFacts", (db) =>
      db
        .select({ fact: knowledgeFactsTable, document: knowledgeDocumentsTable })
        .from(knowledgeFactsTable)
        .innerJoin(knowledgeDocumentsTable, eq(knowledgeFactsTable.documentId, knowledgeDocumentsTable.id))
        .where(
          and(
            or(
              ...terms.flatMap((term) => [
                like(knowledgeFactsTable.subject, `%${term}%`),
                like(knowledgeFactsTable.predicate, `%${term}%`),
                like(knowledgeFactsTable.object, `%${term}%`),
              ])
            ),
            visibleWhere(input.profileId)
          )
        )
        .orderBy(desc(knowledgeFactsTable.confidence))
        .limit(input.limit)
    );
    return rows.map((row) => ({ ...toFact(row.fact), document: toDocument(row.document) }));
  });

export type { KnowledgeDocumentScope, KnowledgeDocumentTrustLevel };
export {
  createKnowledgeChunk,
  createKnowledgeDocument,
  createKnowledgeFacts,
  deleteKnowledgeChunkFtsEntries,
  deleteKnowledgeDocument,
  findKnowledgeDocumentByChecksum,
  getKnowledgeChunksByIds,
  getKnowledgeDocumentDetail,
  listKnowledgeDocumentsVisible,
  listKnowledgeFactsByChunkIds,
  searchKnowledgeChunkText,
  searchKnowledgeChunkTextFallback,
  searchKnowledgeFacts,
  upsertKnowledgeChunkFts,
};
