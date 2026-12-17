import type { Client } from "@libsql/client";
import type { InferInsertModel, InferSelectModel, SQL } from "drizzle-orm";
import { eq } from "drizzle-orm";
import type { AnySQLiteTable, SQLiteColumn } from "drizzle-orm/sqlite-core";
import { Effect, Metric } from "effect";

import { type ConflictError, Database, type DatabaseClient, type DbError, fromPromise } from "./client";

const dbQueriesTotal = Metric.counter("neobuni_db_queries_total");
const dbQueryFailuresTotal = Metric.counter("neobuni_db_query_failures_total");

export type DbFailure = DbError | ConflictError;

export const runQuery = <A>(operation: string, run: (db: DatabaseClient) => PromiseLike<A>): Effect.Effect<A, DbFailure, Database> =>
  Effect.gen(function* () {
    const { db } = yield* Database;
    return yield* fromPromise(operation, async () => await run(db));
  }).pipe(
    Effect.tap(() => Metric.update(dbQueriesTotal, 1)),
    Effect.tapError(() => Metric.update(dbQueryFailuresTotal, 1)),
    Effect.withSpan(`db.${operation}`, { attributes: { operation } }),
    Effect.annotateLogs({ dbOperation: operation })
  );

export const runWrite = (operation: string, run: (db: DatabaseClient) => PromiseLike<unknown>): Effect.Effect<void, DbFailure, Database> =>
  runQuery(operation, run).pipe(Effect.asVoid);

export const runClient = <A>(operation: string, run: (client: Client) => PromiseLike<A>): Effect.Effect<A, DbFailure, Database> =>
  Effect.gen(function* () {
    const { client } = yield* Database;
    return yield* fromPromise(operation, async () => await run(client));
  }).pipe(Effect.withSpan(`db.${operation}`, { attributes: { operation } }), Effect.annotateLogs({ dbOperation: operation }));

export const runQueryFirst = <A>(operation: string, run: (db: DatabaseClient) => PromiseLike<A[]>): Effect.Effect<A | null, DbFailure, Database> =>
  runQuery(operation, async (db) => (await run(db))[0] ?? null);

export const runQueryFirstMap = <A, B>(
  operation: string,
  run: (db: DatabaseClient) => PromiseLike<A[]>,
  map: (row: A) => B
): Effect.Effect<B | null, DbFailure, Database> => Effect.map(runQueryFirst(operation, run), (row) => (row === null ? null : map(row)));

export const runQueryMap = <A, B>(
  operation: string,
  run: (db: DatabaseClient) => PromiseLike<A[]>,
  map: (row: A) => B
): Effect.Effect<B[], DbFailure, Database> => runQuery(operation, async (db) => (await run(db)).map(map));

export const firstById = <T extends AnySQLiteTable, O>(operation: string, table: T, id: string, map: (row: InferSelectModel<T>) => O) =>
  oneMap(
    operation,
    (db) =>
      db
        .select()
        .from(table)
        .where(eq((table as T & { id: SQLiteColumn }).id, id))
        .limit(1),
    map
  );

export const firstWhere = <T extends AnySQLiteTable, O>(operation: string, table: T, where: SQL | undefined, map: (row: InferSelectModel<T>) => O) =>
  oneMap(operation, (db) => db.select().from(table).where(where).limit(1), map);

export const allWhere = <T extends AnySQLiteTable, O>(operation: string, table: T, where: SQL | undefined, map: (row: InferSelectModel<T>) => O) =>
  many(operation, (db) => db.select().from(table).where(where), map);

export const insertOne = <T extends AnySQLiteTable, O>(operation: string, table: T, values: InferInsertModel<T>, map: (row: InferSelectModel<T>) => O) =>
  q(operation, async (db) => {
    const rows = await (db
      .insert(table)
      .values(values as never)
      .returning() as PromiseLike<InferSelectModel<T>[]>);
    return map(rows[0]!);
  });

export const updateWhere = <T extends AnySQLiteTable, O>(
  operation: string,
  table: T,
  values: Partial<InferInsertModel<T>>,
  where: SQL | undefined,
  map: (row: InferSelectModel<T>) => O
) =>
  oneMap(
    operation,
    (db) =>
      db
        .update(table)
        .set(values as never)
        .where(where)
        .returning() as PromiseLike<InferSelectModel<T>[]>,
    map
  );

export const deleteWhere = <T extends AnySQLiteTable>(operation: string, table: T, where: SQL | undefined) =>
  write(operation, (db) => db.delete(table).where(where));

export const q = runQuery;
export const one = runQueryFirst;
export const oneMap = runQueryFirstMap;
export const many = runQueryMap;
export const write = runWrite;
export const clientQuery = runClient;
