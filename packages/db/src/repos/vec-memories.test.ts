import { describe, expect, layer } from "@effect/vitest";
import { Effect } from "effect";

import { ConflictError, Database, DbError, ensureSchema, fromPromise, MEMORY_EMBEDDING_DIMENSIONS } from "../client";
import { executeStatements, testDatabaseLayer } from "../testing/test-database";
import { clearMemoryEmbeddings, deleteMemoryEmbedding, searchSimilarMemories, upsertMemoryEmbedding } from "./vec-memories";

const embeddingAt = (primary: number, secondary = 0) => {
  const embedding = new Float32Array(MEMORY_EMBEDDING_DIMENSIONS);
  embedding[0] = primary;
  embedding[1] = secondary;
  return embedding;
};

describe("vec memories repo", () => {
  layer(testDatabaseLayer("vec-memories"))("vec memories repo", (it) => {
    it.effect("fails with a typed DbError when vec_memories table is unavailable", () =>
      Effect.gen(function* () {
        yield* executeStatements(["DROP INDEX IF EXISTS vec_memories_idx", "DROP TABLE IF EXISTS vec_memories"]);

        const embedding = embeddingAt(0.1, 0.2);
        const expectDbError = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
          Effect.gen(function* () {
            const error = yield* Effect.flip(effect);

            expect(error).toBeInstanceOf(DbError);
            expect(error).toMatchObject({ _tag: "DbError" });
          });

        yield* expectDbError(upsertMemoryEmbedding("memory-1", embedding));
        yield* expectDbError(deleteMemoryEmbedding("memory-1"));
        yield* expectDbError(clearMemoryEmbeddings);
        yield* expectDbError(searchSimilarMemories(embedding, 5));
      })
    );

    it.effect("stores, searches, deletes and clears embeddings once the vector schema exists", () =>
      Effect.gen(function* () {
        yield* ensureSchema;

        const query = embeddingAt(1);
        yield* upsertMemoryEmbedding("memory-1", query);
        yield* upsertMemoryEmbedding("memory-2", embeddingAt(0.9, 0.1));

        const matches = yield* searchSimilarMemories(query, 5);

        expect(matches.map((match) => match.memoryId)).toEqual(["memory-1", "memory-2"]);
        expect(matches[0]?.distance).toBeCloseTo(0, 5);
        expect(matches[1]?.distance).toBeGreaterThan(matches[0]?.distance ?? 0);

        yield* deleteMemoryEmbedding("memory-1");
        expect(yield* searchSimilarMemories(query, 5)).toMatchObject([{ memoryId: "memory-2" }]);

        yield* clearMemoryEmbeddings;
        expect(yield* searchSimilarMemories(query, 5)).toEqual([]);
      })
    );

    it.effect("maps duplicate primary keys to ConflictError", () =>
      Effect.gen(function* () {
        const { client } = yield* Database;
        yield* fromPromise("createConflictTable", () => client.execute("CREATE TABLE conflict_probe (id TEXT PRIMARY KEY, value TEXT NOT NULL)"));
        yield* fromPromise("insertConflictRow", () =>
          client.execute({
            sql: "INSERT INTO conflict_probe (id, value) VALUES (?, ?)",
            args: ["row-1", "first"],
          })
        );
        const error = yield* Effect.flip(
          fromPromise("insertConflictRow", () =>
            client.execute({
              sql: "INSERT INTO conflict_probe (id, value) VALUES (?, ?)",
              args: ["row-1", "second"],
            })
          )
        );
        expect(error).toBeInstanceOf(ConflictError);
        expect(error).toMatchObject({
          _tag: "ConflictError",
          resource: "insertConflictRow",
        });
      })
    );
  });
});
