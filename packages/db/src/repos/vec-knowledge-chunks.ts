import { Effect } from "effect";

import { runClient } from "../repo-helpers";

const toBytes = (embedding: Float32Array) => new Uint8Array(embedding.buffer, embedding.byteOffset, embedding.byteLength);

export const upsertKnowledgeChunkEmbedding = (chunkId: string, embedding: Float32Array) =>
  runClient("upsertKnowledgeChunkEmbedding", (client) =>
    client.execute({
      sql: "INSERT OR REPLACE INTO vec_knowledge_chunks(chunk_id, embedding) VALUES (?, vector32(?))",
      args: [chunkId, toBytes(embedding)],
    })
  ).pipe(Effect.asVoid);

export const deleteKnowledgeChunkEmbedding = (chunkId: string) =>
  runClient("deleteKnowledgeChunkEmbedding", (client) =>
    client.execute({
      sql: "DELETE FROM vec_knowledge_chunks WHERE chunk_id = ?",
      args: [chunkId],
    })
  ).pipe(Effect.asVoid);

export const searchSimilarKnowledgeChunks = (queryEmbedding: Float32Array, limit: number) =>
  runClient("searchSimilarKnowledgeChunks", async (client) => {
    const bytes = toBytes(queryEmbedding);
    const result = await client.execute({
      sql: `
      SELECT v.chunk_id AS chunk_id,
             vector_distance_cos(v.embedding, vector32(?)) AS distance
      FROM vector_top_k('vec_knowledge_chunks_idx', vector32(?), ?) AS t
      JOIN vec_knowledge_chunks AS v ON v.rowid = t.id
      ORDER BY distance ASC
    `,
      args: [bytes, bytes, limit],
    });
    return result.rows.map((row) => ({
      chunkId: String(row.chunk_id),
      distance: Number(row.distance),
    }));
  });
