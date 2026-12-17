import { Effect } from "effect";

import { runClient } from "../repo-helpers";

const toBytes = (embedding: Float32Array) => new Uint8Array(embedding.buffer, embedding.byteOffset, embedding.byteLength);

export const upsertMemoryEmbedding = (memoryId: string, embedding: Float32Array) =>
  runClient("upsertMemoryEmbedding", (client) =>
    client.execute({
      sql: "INSERT OR REPLACE INTO vec_memories(memory_id, embedding) VALUES (?, vector32(?))",
      args: [memoryId, toBytes(embedding)],
    })
  ).pipe(Effect.asVoid);

export const deleteMemoryEmbedding = (memoryId: string) =>
  runClient("deleteMemoryEmbedding", (client) =>
    client.execute({
      sql: "DELETE FROM vec_memories WHERE memory_id = ?",
      args: [memoryId],
    })
  ).pipe(Effect.asVoid);

export const clearMemoryEmbeddings = runClient("clearMemoryEmbeddings", (client) => client.execute("DELETE FROM vec_memories")).pipe(Effect.asVoid);

export const searchSimilarMemories = (queryEmbedding: Float32Array, limit: number) =>
  runClient("searchSimilarMemories", async (client) => {
    const bytes = toBytes(queryEmbedding);
    const result = await client.execute({
      sql: `
      SELECT v.memory_id AS memory_id,
             vector_distance_cos(v.embedding, vector32(?)) AS distance
      FROM vector_top_k('vec_memories_idx', vector32(?), ?) AS t
      JOIN vec_memories AS v ON v.rowid = t.id
      ORDER BY distance ASC
    `,
      args: [bytes, bytes, limit],
    });
    return result.rows.map((row) => ({
      memoryId: String(row.memory_id),
      distance: Number(row.distance),
    }));
  });
