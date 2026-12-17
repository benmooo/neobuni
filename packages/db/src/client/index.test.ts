import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";

import { ConflictError, Database, ensureSchema, fromPromise, getDatabaseHealth, MEMORY_EMBEDDING_DIMENSIONS, redactDatabaseUrl } from "./index";

const uniqueDatabasePath = (label: string) => join(tmpdir(), `neobuni-client-${label}-${process.pid}-${Date.now()}-${randomUUID().slice(0, 8)}.db`);

const removeDatabaseFiles = (path: string) => {
  for (const suffix of ["", "-wal", "-shm"]) {
    rmSync(`${path}${suffix}`, { force: true });
  }
};

describe("db client libsql configuration", () => {
  it.effect("opens a durable file database and reports libsql runtime status", () =>
    Effect.gen(function* () {
      const databasePath = uniqueDatabasePath("main");
      const databaseUrl = `file:${databasePath}`;
      const secondaryDatabasePath = uniqueDatabasePath("secondary");
      const secondaryDatabaseUrl = `file:${secondaryDatabasePath}`;
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          removeDatabaseFiles(databasePath);
          removeDatabaseFiles(secondaryDatabasePath);
        })
      );

      const program = Effect.gen(function* () {
        const { client } = yield* Database;
        const probe = yield* fromPromise("probe", () => client.execute("SELECT 1 AS value"));

        expect(probe.rows[0]?.value).toBe(1);

        const health = yield* getDatabaseHealth;

        expect(health.main.reachable).toBe(true);
        expect(health.main.fileExists).toBe(true);
        expect(health.vector.expectedDimensions).toBe(MEMORY_EMBEDDING_DIMENSIONS);

        yield* fromPromise("createDurabilityTable", () => client.execute("CREATE TABLE client_durability (id TEXT PRIMARY KEY, value TEXT NOT NULL)"));
        yield* fromPromise("insertDurabilityRow", () =>
          client.execute({
            sql: "INSERT INTO client_durability (id, value) VALUES (?, ?)",
            args: ["row-1", "persisted"],
          })
        );
      });

      yield* program.pipe(
        Effect.provide(Database.layerFromConfig({ url: databaseUrl }), {
          local: true,
        })
      );

      yield* Effect.gen(function* () {
        const { client } = yield* Database;
        yield* fromPromise("switchClient", () => client.execute("SELECT 1 AS value"));
      }).pipe(Effect.provide(Database.layerFromConfig({ url: secondaryDatabaseUrl }), { local: true }));

      yield* Effect.gen(function* () {
        const { client } = yield* Database;
        const reloaded = yield* fromPromise("selectDurabilityRow", () => client.execute("SELECT value FROM client_durability WHERE id = 'row-1'"));
        expect(reloaded.rows[0]?.value).toBe("persisted");
      }).pipe(
        Effect.provide(Database.layerFromConfig({ url: databaseUrl }), {
          local: true,
        })
      );
    })
  );

  it.effect("provisions vector and full-text tables next to the main schema", () =>
    Effect.gen(function* () {
      const path = uniqueDatabasePath("schema");
      yield* Effect.addFinalizer(() => Effect.sync(() => removeDatabaseFiles(path)));

      yield* Effect.gen(function* () {
        yield* ensureSchema;
        const { client } = yield* Database;
        const tables = yield* fromPromise("readTables", () =>
          client.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('vec_memories', 'vec_knowledge_chunks', 'fts_knowledge_chunks')")
        );
        const indexes = yield* fromPromise("readIndexes", () =>
          client.execute("SELECT name FROM sqlite_master WHERE type = 'index' AND name IN ('vec_memories_idx', 'vec_knowledge_chunks_idx')")
        );

        expect(tables.rows.map((row) => row.name).sort()).toEqual(["fts_knowledge_chunks", "vec_knowledge_chunks", "vec_memories"]);
        expect(indexes.rows.map((row) => row.name).sort()).toEqual(["vec_knowledge_chunks_idx", "vec_memories_idx"]);
      }).pipe(
        Effect.provide(Database.layerFromConfig({ url: `file:${path}` }), {
          local: true,
        })
      );
    })
  );

  it.effect("stores embeddings in the same database as the relational schema", () =>
    Effect.gen(function* () {
      const path = uniqueDatabasePath("embeddings");
      yield* Effect.addFinalizer(() => Effect.sync(() => removeDatabaseFiles(path)));

      yield* Effect.gen(function* () {
        yield* ensureSchema;
        const { client } = yield* Database;
        const embedding = new Float32Array(MEMORY_EMBEDDING_DIMENSIONS);
        embedding[0] = 1;

        yield* fromPromise("insertEmbedding", () =>
          client.execute({
            sql: "INSERT OR REPLACE INTO vec_memories (memory_id, embedding) VALUES (?, vector32(?))",
            args: ["memory-1", new Uint8Array(embedding.buffer, embedding.byteOffset, embedding.byteLength)],
          })
        );

        const stored = yield* fromPromise("selectEmbedding", () =>
          client.execute({
            sql: "SELECT memory_id FROM vec_memories WHERE memory_id = ?",
            args: ["memory-1"],
          })
        );

        expect(stored.rows[0]?.memory_id).toBe("memory-1");
      }).pipe(
        Effect.provide(Database.layerFromConfig({ url: `file:${path}` }), {
          local: true,
        })
      );
    })
  );
});

describe("database health", () => {
  it.effect("reports the vector store once the runtime schema exists", () =>
    Effect.gen(function* () {
      const healthPath = join(tmpdir(), `neobuni-health-${process.pid}-${Date.now()}.db`);
      yield* Effect.addFinalizer(() => Effect.sync(() => removeDatabaseFiles(healthPath)));

      yield* Effect.gen(function* () {
        yield* ensureSchema;
        const health = yield* getDatabaseHealth;

        expect(health.overallReady).toBe(true);
        expect(health.main).toEqual({
          fileExists: true,
          filePath: healthPath.split("/").at(-1),
          reachable: true,
        });
        expect(health.vector.tableExists).toBe(true);
        expect(health.vector.tableQueryable).toBe(true);
        expect(health.vector.schemaReady).toBe(true);
        expect(health.vector.actualDimensions).toBe(MEMORY_EMBEDDING_DIMENSIONS);
      }).pipe(
        Effect.provide(Database.layerFromConfig({ url: `file:${healthPath}` }), {
          local: true,
        })
      );
    })
  );

  it.effect("maps duplicate primary keys to ConflictError", () =>
    Effect.gen(function* () {
      const path = uniqueDatabasePath("conflict");
      yield* Effect.addFinalizer(() => Effect.sync(() => removeDatabaseFiles(path)));

      yield* Effect.gen(function* () {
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
      }).pipe(
        Effect.provide(Database.layerFromConfig({ url: `file:${path}` }), {
          local: true,
        })
      );
    })
  );
});

describe("redactDatabaseUrl", () => {
  it.effect("keeps only the file name for local databases", () =>
    Effect.sync(() => {
      expect(redactDatabaseUrl("file:/Users/me/apps/server/local.db")).toBe("file:local.db");
    })
  );

  it.effect("drops credentials from remote databases", () =>
    Effect.sync(() => {
      expect(redactDatabaseUrl("postgres://user:secret@db.internal:5432/app")).toBe("postgres://db.internal:5432");
    })
  );

  it.effect("falls back to a marker for unparsable values", () =>
    Effect.sync(() => {
      expect(redactDatabaseUrl("not a url")).toBe("configured");
    })
  );
});
