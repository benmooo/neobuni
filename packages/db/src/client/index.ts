import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

import { type Client, createClient } from "@libsql/client";
import { ConflictError, DbError } from "@neobuni/contracts";
import { drizzle } from "drizzle-orm/libsql";
import { Context, Effect, Layer, Predicate } from "effect";

import { relations } from "../relations";
import * as schema from "../schema";

export { ConflictError, DbError };

export const MEMORY_EMBEDDING_DIMENSIONS = 1024;

interface DatabaseConfig {
  readonly authToken?: string;
  readonly url: string;
}

const UNIQUE_CONSTRAINT_CODES = new Set(["SQLITE_CONSTRAINT_PRIMARYKEY", "SQLITE_CONSTRAINT_UNIQUE"]);

const MAX_CAUSE_DEPTH = 10;

const isUniqueConstraint = (cause: unknown): boolean => {
  let current: unknown = cause;

  for (let depth = 0; depth <= MAX_CAUSE_DEPTH; depth += 1) {
    if (current === null || current === undefined) {
      return false;
    }

    if (!Predicate.isObject(current)) {
      return false;
    }

    const code = current.code;
    const extendedCode = current.extendedCode;

    if ((Predicate.isString(code) && UNIQUE_CONSTRAINT_CODES.has(code)) || (Predicate.isString(extendedCode) && UNIQUE_CONSTRAINT_CODES.has(extendedCode))) {
      return true;
    }

    current = current.cause;
  }

  return false;
};

const mapDatabaseError = (operation: string, cause: unknown) =>
  isUniqueConstraint(cause)
    ? new ConflictError({
        resource: operation,
        message: "Database constraint violation",
        cause,
      })
    : new DbError({ operation, cause });

export const fromPromise = <A>(operation: string, run: () => Promise<A>): Effect.Effect<A, DbError | ConflictError> =>
  Effect.tryPromise({
    try: run,
    catch: (cause) => mapDatabaseError(operation, cause),
  });

const createDrizzle = (client: Client) => drizzle({ client, relations });

export type DatabaseClient = ReturnType<typeof createDrizzle>;

export interface DatabaseShape {
  readonly client: Client;
  readonly db: DatabaseClient;
  readonly url: string;
}

const resolveDefaultConfig = (): DatabaseConfig => ({
  url: process.env.DATABASE_URL ?? `file:${process.cwd()}/.data/neobuni.db`,
  authToken: process.env.DATABASE_AUTH_TOKEN,
});

const ensureDirectory = (url: string) => {
  if (!url.startsWith("file:")) {
    return;
  }

  const path = url.slice("file:".length);

  if (path === ":memory:" || path.startsWith(":memory:")) {
    return;
  }

  mkdirSync(dirname(path), { recursive: true });
};

const openClient = (config: DatabaseConfig): Client => {
  ensureDirectory(config.url);
  return createClient(config.authToken === undefined ? { url: config.url } : { url: config.url, authToken: config.authToken });
};

export class Database extends Context.Service<Database, DatabaseShape>()("@neobuni/db/Database") {
  static readonly layerFromConfig = (config: DatabaseConfig): Layer.Layer<Database> =>
    Layer.effect(
      Database,
      Effect.gen(function* () {
        const client = yield* Effect.acquireRelease(
          Effect.sync(() => openClient(config)),
          (open) => Effect.sync(() => open.close())
        );

        return Database.of({
          client,
          db: createDrizzle(client),
          url: config.url,
        });
      })
    );

  static readonly layer = Database.layerFromConfig(resolveDefaultConfig());

  static readonly layerFromClient = (client: Client, url: string, db?: DatabaseClient): Layer.Layer<Database> =>
    Layer.succeed(
      Database,
      Database.of({
        client,
        db: db ?? createDrizzle(client),
        url,
      })
    );
}

const ensureKnowledgeSchema = Effect.gen(function* () {
  const database = yield* Database;
  yield* fromPromise("ensureKnowledgeSchema", () =>
    database.client.execute(`
    CREATE VIRTUAL TABLE IF NOT EXISTS fts_knowledge_chunks USING fts5(
      chunk_id UNINDEXED,
      content,
      keywords
    );
  `)
  );
});

const ensureVectorSchema = Effect.gen(function* () {
  const database = yield* Database;
  yield* fromPromise("ensureVectorSchema", async () => {
    await database.client.execute(`
      CREATE TABLE IF NOT EXISTS vec_memories (
        memory_id TEXT PRIMARY KEY,
        embedding F32_BLOB(${MEMORY_EMBEDDING_DIMENSIONS})
      );
    `);
    await database.client.execute(`
      CREATE TABLE IF NOT EXISTS vec_knowledge_chunks (
        chunk_id TEXT PRIMARY KEY,
        embedding F32_BLOB(${MEMORY_EMBEDDING_DIMENSIONS})
      );
    `);
    await database.client.execute(`
      CREATE INDEX IF NOT EXISTS vec_memories_idx
        ON vec_memories (libsql_vector_idx(embedding));
    `);
    await database.client.execute(`
      CREATE INDEX IF NOT EXISTS vec_knowledge_chunks_idx
        ON vec_knowledge_chunks (libsql_vector_idx(embedding));
    `);
  });
});

export const ensureSchema = Effect.gen(function* () {
  yield* ensureKnowledgeSchema;
  yield* ensureVectorSchema;
});

export const ensureSchemaEffect = ensureSchema;

export const redactDatabaseUrl = (url: string): string => {
  if (url.startsWith("file:")) {
    const name = url.split("/").filter(Boolean).at(-1) ?? "database";
    return `file:${name}`;
  }
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return "configured";
  }
};

const filePathOf = (url: string): string => {
  if (!url.startsWith("file:")) {
    return redactDatabaseUrl(url);
  }

  const path = url.slice("file:".length);
  return path.split("/").filter(Boolean).at(-1) ?? "database";
};

const localPathOf = (url: string): string | null => (url.startsWith("file:") ? url.slice("file:".length) : null);

const probeDatabase = <A>(operation: string, run: () => Promise<A>): Effect.Effect<A | null> =>
  Effect.tryPromise({
    try: run,
    catch: (cause) => new DbError({ operation, cause }),
  }).pipe(Effect.catchTag("DbError", () => Effect.succeed(null)));

const vectorTableStatus = Effect.gen(function* () {
  const { client } = yield* Database;
  const status = {
    actualDimensions: null as number | null,
    extensionLoaded: false,
    schemaReady: false,
    tableExists: false,
    tableQueryable: false,
  };

  status.extensionLoaded = (yield* probeDatabase("probeVectorExtension", () => client.execute("SELECT vector_extract(vector('[1.0]')) AS probe"))) !== null;

  const table = yield* probeDatabase("inspectVectorTable", () =>
    client.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'vec_memories'")
  );
  status.tableExists = table !== null && table.rows.length > 0;

  if (!(status.tableExists && status.extensionLoaded)) {
    return status;
  }

  const schema = yield* Effect.tryPromise({
    try: async () => {
      const columns = await client.execute("PRAGMA table_info(vec_memories)");
      const embedding = columns.rows.find((row) => String(row.name ?? "") === "embedding");
      const declared = String(embedding?.type ?? "");
      const match = /F32_BLOB\((\d+)\)/.exec(declared);
      const actualDimensions = match?.[1] ? Number(match[1]) : null;
      const hasMemoryId = columns.rows.some((row) => String(row.name ?? "") === "memory_id");
      return { actualDimensions, schemaReady: hasMemoryId && actualDimensions === MEMORY_EMBEDDING_DIMENSIONS };
    },
    catch: (cause) => new DbError({ operation: "inspectVectorSchema", cause }),
  }).pipe(Effect.catchTag("DbError", () => Effect.succeed({ actualDimensions: null as number | null, schemaReady: false })));
  status.actualDimensions = schema.actualDimensions;
  status.schemaReady = schema.schemaReady;

  status.tableQueryable = (yield* probeDatabase("probeVectorQuery", () => client.execute("SELECT memory_id FROM vec_memories LIMIT 1"))) !== null;

  return status;
});

export const getDatabaseHealth = Effect.gen(function* () {
  const database = yield* Database;
  const url = database.url;
  const localPath = localPathOf(url);
  const filePath = filePathOf(url);
  const fileExists = localPath === null ? true : localPath.startsWith(":memory:") || existsSync(localPath);

  const reachable = (yield* probeDatabase("pingDatabase", () => database.client.execute("SELECT 1"))) !== null;

  const vector = reachable
    ? yield* vectorTableStatus
    : {
        actualDimensions: null,
        extensionLoaded: false,
        schemaReady: false,
        tableExists: false,
        tableQueryable: false,
      };

  return {
    overallReady: reachable && vector.extensionLoaded && vector.schemaReady && vector.tableQueryable,
    main: { fileExists, filePath, reachable },
    vector: {
      ...vector,
      expectedDimensions: MEMORY_EMBEDDING_DIMENSIONS,
      fileExists,
      filePath,
      reachable: vector.tableQueryable,
    },
  };
});

export { schema };
