import { Database, fromPromise, getMemoryEmbeddingProviderConfig, upsertKnowledgeChunkEmbedding } from "@neobuni/db";
import { Effect, Layer, ManagedRuntime, Schema } from "effect";

import { embedQueryForSearch } from "../src/digest/embedding-service";
import { toOpenAICompatibleConfig } from "../src/digest/memory-provider-config";
import { HttpClient } from "../src/effect/http";
import { ProviderService } from "../src/providers/ProviderService";

const CONCURRENCY = 4;
const LIMIT = 1000;

const profileId = process.env.PROFILE_ID?.trim() ?? "";
const databaseConfig = {
  authToken: process.env.DATABASE_AUTH_TOKEN,
  url: process.env.DATABASE_URL ?? `file:${process.cwd()}/.data/neobuni.db`,
};

if (!profileId) {
  throw new Error("usage: PROFILE_ID=... bun run embed-knowledge.ts");
}

class EmbedKnowledgeError extends Schema.TaggedError<EmbedKnowledgeError>()("EmbedKnowledgeError", {
  operation: Schema.String,
  message: Schema.String,
}) {}

const main = Effect.gen(function* () {
  const embeddingConfig = toOpenAICompatibleConfig(yield* getMemoryEmbeddingProviderConfig(profileId));
  if (!embeddingConfig) {
    return yield* Effect.fail(
      new EmbedKnowledgeError({
        operation: "resolveEmbeddingConfig",
        message: `No memory_embedding provider configured for profile ${profileId}`,
      })
    );
  }

  const database = yield* Database;
  yield* fromPromise("embedKnowledgeBusyTimeout", () => database.client.execute("PRAGMA busy_timeout = 15000"));
  const { rows } = yield* fromPromise("embedKnowledgeChunks", () =>
    database.client.execute({
      args: [profileId, LIMIT],
      sql: `SELECT c.id AS id, c.content AS content
          FROM knowledge_chunks c
          JOIN knowledge_documents d ON d.id = c.document_id
          LEFT JOIN vec_knowledge_chunks v ON v.chunk_id = c.id
          WHERE v.chunk_id IS NULL
            AND (d.profile_id = ? OR d.scope = 'global')
          ORDER BY c.created_at, c.chunk_index
          LIMIT ?`,
    })
  );

  console.log(`chunks to embed: ${rows.length}`);

  let cursor = 0;
  let done = 0;
  const worker = Effect.gen(function* () {
    while (cursor < rows.length) {
      const row = rows[cursor];
      cursor += 1;
      if (!row) {
        continue;
      }
      const embedding = yield* embedQueryForSearch(embeddingConfig, String(row.content ?? ""));
      yield* upsertKnowledgeChunkEmbedding(String(row.id ?? ""), embedding);
      done += 1;
      if (done % 25 === 0) {
        console.log(`  embedded ${done}/${rows.length}`);
      }
    }
  });

  yield* Effect.forEach(
    Array.from({ length: CONCURRENCY }, () => worker),
    (run) => run,
    { concurrency: "unbounded", discard: true }
  );
  console.log(`done: ${done} chunks embedded`);
});

const infra = Layer.merge(Database.layerFromConfig(databaseConfig), HttpClient.layer);
const runtime = ManagedRuntime.make(Layer.merge(infra, ProviderService.layer.pipe(Layer.provide(infra))));

try {
  await runtime.runPromise(main);
} finally {
  await runtime.dispose();
}
