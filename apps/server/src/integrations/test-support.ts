import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { Database } from "@neobuni/db";
import { Effect, type Layer } from "effect";

const MIGRATIONS_DIRECTORY = fileURLToPath(new URL("../../../../packages/db/src/migrations", import.meta.url));

const migrationStatements = readdirSync(MIGRATIONS_DIRECTORY, {
  withFileTypes: true,
})
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort()
  .flatMap((directory) =>
    readFileSync(join(MIGRATIONS_DIRECTORY, directory, "migration.sql"), "utf8")
      .split("--> statement-breakpoint")
      .map((statement) => statement.trim())
      .filter((statement) => statement.length > 0)
  );

const testDatabaseLayer = () => Database.layerFromConfig({ url: "file::memory:" });

const setupTestSchema = Effect.gen(function* () {
  const database = yield* Database;
  yield* Effect.promise(() => database.client.batch([...migrationStatements], "write"));
});

const seedProfile = (profileId: string) =>
  Effect.gen(function* () {
    const database = yield* Database;
    const now = "2026-05-01T00:00:00.000Z";
    yield* Effect.promise(() =>
      database.client.execute({
        sql: "INSERT INTO profiles (id, name, kind, timezone, archived_at, created_at, updated_at) VALUES (?, ?, 'personal', 'Asia/Shanghai', NULL, ?, ?)",
        args: [profileId, `Profile ${profileId}`, now, now],
      })
    );
  });

export { seedProfile, setupTestSchema, testDatabaseLayer };
export type TestLayer = Layer.Layer<Database>;
