import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { Context, Effect, Layer } from "effect";

import { type ConflictError, Database, type DbError, ensureSchema, fromPromise } from "../client";

const MIGRATIONS_DIRECTORY = join(dirname(fileURLToPath(import.meta.url)), "../migrations");
const STATEMENT_BREAKPOINT = "--> statement-breakpoint";

const splitStatements = (sql: string): string[] =>
  sql
    .split(STATEMENT_BREAKPOINT)
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);

const readMigrationStatements = (): string[] =>
  readdirSync(MIGRATIONS_DIRECTORY, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .flatMap((directory) => splitStatements(readFileSync(join(MIGRATIONS_DIRECTORY, directory, "migration.sql"), "utf8")));

const removeDatabaseFiles = (path: string) => {
  for (const suffix of ["", "-wal", "-shm"]) {
    rmSync(`${path}${suffix}`, { force: true });
  }
};

export const testDatabaseLayer = (prefix: string): Layer.Layer<Database, DbError | ConflictError> =>
  Layer.effect(
    Database,
    Effect.gen(function* () {
      const path = join(tmpdir(), `neobuni-test-${prefix}-${process.pid}-${Date.now()}-${randomUUID().slice(0, 8)}.db`);
      const url = `file:${path}`;
      yield* Effect.addFinalizer(() => Effect.sync(() => removeDatabaseFiles(path)));
      const scope = yield* Effect.scope;
      const context = yield* Layer.buildWithScope(Database.layerFromConfig({ url }), scope);
      const database = Context.get(context, Database);
      yield* fromPromise("migrateTestDatabase", () => database.client.migrate(readMigrationStatements()));
      yield* ensureSchema.pipe(Effect.provideService(Database, database));
      return database;
    })
  );

export const executeStatements = (statements: readonly string[]) =>
  Effect.gen(function* () {
    const { client } = yield* Database;
    yield* fromPromise("executeStatements", () => client.batch([...statements]));
  });

export const resetTables = (...tables: string[]) => executeStatements(tables.map((table) => `DELETE FROM ${table}`));

export const seedTestProfile = (
  input: {
    userId?: string;
    profileId?: string;
    userName?: string;
    email?: string;
    profileName?: string;
    timezone?: string;
    archivedAt?: string | null;
    createdAt?: string;
    updatedAt?: string;
  } = {}
) =>
  Effect.gen(function* () {
    const { client } = yield* Database;
    const now = Date.now();
    const userId = input.userId ?? "user-1";
    const profileId = input.profileId ?? "profile-1";
    const createdAt = input.createdAt ?? "2026-05-01T00:00:00.000Z";
    const updatedAt = input.updatedAt ?? createdAt;
    yield* fromPromise("seedTestProfile", async () => {
      await client.execute({
        sql: "INSERT INTO `user` (id, name, email, email_verified, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)",
        args: [userId, input.userName ?? "Test", input.email ?? "test@example.com", now, now],
      });
      await client.execute({
        sql: "INSERT INTO profiles (id, owner_user_id, name, kind, timezone, archived_at, created_at, updated_at) VALUES (?, ?, ?, 'personal', ?, ?, ?, ?)",
        args: [profileId, userId, input.profileName ?? "Test", input.timezone ?? "Asia/Shanghai", input.archivedAt ?? null, createdAt, updatedAt],
      });
    });
    return { userId, profileId };
  });

export const seedTestConversation = (
  input: {
    id?: string;
    profileId?: string;
    title?: string;
    modelKey?: string;
    hidden?: boolean | number;
    status?: string;
    createdAt?: string;
    updatedAt?: string;
  } = {}
) =>
  Effect.gen(function* () {
    const { client } = yield* Database;
    const id = input.id ?? "conversation-1";
    const createdAt = input.createdAt ?? "2026-05-01T00:00:00.000Z";
    const hidden = typeof input.hidden === "boolean" ? (input.hidden ? 1 : 0) : (input.hidden ?? 0);
    yield* fromPromise("seedTestConversation", () =>
      client.execute({
        sql: "INSERT INTO conversations (id, profile_id, title, model_key, hidden, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        args: [
          id,
          input.profileId ?? "profile-1",
          input.title ?? "Test Conversation",
          input.modelKey ?? "default",
          hidden,
          input.status ?? "active",
          createdAt,
          input.updatedAt ?? createdAt,
        ],
      })
    );
    return id;
  });

export const seedTestMessage = (input: {
  id?: string;
  conversationId?: string;
  role?: "system" | "user" | "assistant" | "tool";
  kind?: "text" | "generated" | "event" | "tool_result";
  content: string;
  metadata?: Record<string, unknown>;
  createdAt?: string;
}) =>
  Effect.gen(function* () {
    const { client } = yield* Database;
    yield* fromPromise("seedTestMessage", () =>
      client.execute({
        sql: "INSERT INTO messages (id, conversation_id, turn_id, role, kind, content, metadata_json, created_at) VALUES (?, ?, NULL, ?, ?, ?, ?, ?)",
        args: [
          input.id ?? crypto.randomUUID(),
          input.conversationId ?? "conversation-1",
          input.role ?? "user",
          input.kind ?? "text",
          input.content,
          JSON.stringify(input.metadata ?? {}),
          input.createdAt ?? "2026-05-01T00:00:00.000Z",
        ],
      })
    );
  });

export const seedTestBinding = (input: {
  id?: string;
  profileId?: string;
  platform?: string;
  scopeType?: string;
  scopeKey?: string;
  conversationId: string;
  lastInboundAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}) =>
  Effect.gen(function* () {
    const { client } = yield* Database;
    const createdAt = input.createdAt ?? "2026-07-02T08:00:00.000Z";
    yield* fromPromise("seedTestBinding", () =>
      client.execute({
        sql: "INSERT INTO external_conversation_bindings (id, profile_id, platform, scope_type, scope_key, conversation_id, last_inbound_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        args: [
          input.id ?? "binding-1",
          input.profileId ?? "profile-1",
          input.platform ?? "discord",
          input.scopeType ?? "guild_channel",
          input.scopeKey ?? "guild-1:channel-1",
          input.conversationId,
          input.lastInboundAt ?? createdAt,
          createdAt,
          input.updatedAt ?? createdAt,
        ],
      })
    );
  });
