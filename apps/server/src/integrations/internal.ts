import type { ConflictError, DbError, IntegrationTimeoutError } from "@neobuni/contracts";
import { IntegrationError } from "@neobuni/contracts";
import { Database } from "@neobuni/db";
import { Clock, Effect, Option, Predicate, Ref, Schema, SchemaGetter } from "effect";

import { type HttpClientShape, type HttpRequestOptions, toIntegrationError } from "../effect/http";

export type ServiceError = DbError | ConflictError | IntegrationError | IntegrationTimeoutError;
export type ConfigError = DbError | ConflictError;

export const integrationError = (integration: string, operation: string, message: string) =>
  new IntegrationError({ integration, operation, message, retryable: false });

export const failIntegration = (integration: string, operation: string, message: string) => Effect.fail(integrationError(integration, operation, message));

export const trimmedNonEmptyString = Schema.Trim.check(Schema.isMinLength(1));

const decodeUnknownTo = <S extends Schema.Top>(schema: S, decode: (value: unknown) => S["Type"]) =>
  Schema.Unknown.pipe(
    Schema.decodeTo(schema, {
      decode: SchemaGetter.transform(decode),
      encode: SchemaGetter.transform((value: S["Type"]) => value),
    }),
    Schema.withDecodingDefault(Effect.succeed(null as unknown))
  );

export const unknownToTrimmedStringOrNull = decodeUnknownTo(Schema.NullOr(Schema.String), (value) =>
  typeof value === "string" && value.trim().length > 0 ? value.trim() : null
);

export const unknownToStringOrNull = decodeUnknownTo(Schema.NullOr(Schema.String), (value) => (typeof value === "string" ? value : null));

export const unknownToFiniteNumberOrNull = decodeUnknownTo(Schema.NullOr(Schema.Number), (value) =>
  typeof value === "number" && Number.isFinite(value) ? value : null
);

export const unknownToIsoDateStringOrNull = decodeUnknownTo(Schema.NullOr(Schema.String), (value) => {
  if (typeof value !== "string" || value.trim().length === 0) {
    return null;
  }
  const parsed = Date.parse(value.trim());
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
});

export const unknownToRecord = decodeUnknownTo(Schema.Record(Schema.String, Schema.Unknown), (value) => (Predicate.isObject(value) ? value : {}));

const jsonRecordSchema = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown));

export const decodeJsonRecord = (value: string) => Schema.decodeUnknownOption(jsonRecordSchema)(value);

export const decodeWith = <S extends Schema.ConstraintDecoder<unknown>>(schema: S, value: unknown) => Schema.decodeUnknownOption(schema)(value);

export const decodeTargets = <S extends Schema.ConstraintDecoder<unknown>, T>(
  value: string | undefined,
  entrySchema: S,
  build: (alias: string, entry: S["Type"]) => T
): T[] => {
  if (!value?.trim()) {
    return [];
  }
  const parsed = decodeJsonRecord(value);
  if (Option.isNone(parsed)) {
    return [];
  }
  return Object.entries(parsed.value)
    .sort(([left], [right]) => left.localeCompare(right))
    .flatMap(([alias, raw]) => {
      const decoded = decodeWith(entrySchema, raw);
      return Option.isNone(decoded) ? [] : [build(alias, decoded.value)];
    });
};

export const provideDatabase =
  (database: Database["Service"]) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.provideService(effect, Database, database);

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

type RequestOptions = Pick<HttpRequestOptions, "timeoutMs" | "maxRetries">;

export const requestIntegration = (
  http: HttpClientShape,
  url: string,
  init: RequestInit,
  integration: string,
  operation: string,
  options: RequestOptions = {}
) => http.request(url, init, { operation, ...options }).pipe(Effect.mapError(toIntegrationError(integration, operation)));

export const requestIntegrationJson = <S extends Schema.Top>(
  http: HttpClientShape,
  schema: S,
  url: string,
  init: RequestInit,
  integration: string,
  operation: string,
  options: RequestOptions = {}
) => http.json(schema, url, init, { operation, ...options }).pipe(Effect.mapError(toIntegrationError(integration, operation)));

export const requestIntegrationJsonOrNull = <S extends Schema.Top>(
  http: HttpClientShape,
  schema: S,
  url: string,
  init: RequestInit,
  integration: string,
  operation: string,
  options: RequestOptions = {}
): Effect.Effect<S["Type"] | null, IntegrationError | IntegrationTimeoutError, S["DecodingServices"]> =>
  http.json(schema, url, init, { operation, ...options }).pipe(
    Effect.catchTag("HttpDecodeError", () => Effect.succeed(null as S["Type"] | null)),
    Effect.mapError(toIntegrationError(integration, operation))
  );

export const postJsonInit = (body: unknown, headers: Record<string, string> = {}, init: RequestInit = {}): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(body),
  ...init,
});

export const parseExpiresIn = (raw: number | string | undefined) => {
  const parsed = typeof raw === "string" ? Number.parseInt(raw, 10) : raw;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : 7200;
};

export interface TokenCache {
  getOrFetch: <E>(input: { key: string; fetch: Effect.Effect<{ token: string; expiresInSeconds: number }, E> }) => Effect.Effect<string, E>;
}

export const makeTokenCache = (): Effect.Effect<TokenCache> =>
  Effect.gen(function* () {
    const store = yield* Ref.make(new Map<string, { expiresAtMs: number; token: string }>());
    const getOrFetch = <E>(input: { key: string; fetch: Effect.Effect<{ token: string; expiresInSeconds: number }, E> }): Effect.Effect<string, E> =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        const cached = (yield* Ref.get(store)).get(input.key);
        if (cached && cached.expiresAtMs > now + 60_000) {
          return cached.token;
        }
        const fetched = yield* input.fetch;
        yield* Ref.update(store, (cache) => {
          const next = new Map(cache);
          next.set(input.key, {
            token: fetched.token,
            expiresAtMs: now + Math.max(60, fetched.expiresInSeconds) * 1000,
          });
          return next;
        });
        return fetched.token;
      });
    return { getOrFetch };
  });

export const makeCachedTokenFetcher =
  <T>(input: {
    cache: TokenCache;
    http: HttpClientShape;
    integration: string;
    operation: string;
    requestOptions: RequestOptions;
    schema: Schema.Schema<T> & { readonly DecodingServices: never };
    request: (transport: { appId: string; appSecret: string; baseUrl: string }) => {
      url: string;
      body: unknown;
      headers?: Record<string, string>;
    };
    read: (payload: T) => { token?: string; expiresInSeconds?: number | string; message?: string };
    missingMessage: string;
  }) =>
  (profileId: string, transport: { appId: string; appSecret: string; baseUrl: string }) =>
    input.cache.getOrFetch({
      key: [profileId, transport.appId, transport.baseUrl].join("::"),
      fetch: Effect.gen(function* () {
        const request = input.request(transport);
        const json = yield* requestIntegrationJson(
          input.http,
          input.schema,
          request.url,
          postJsonInit(request.body, request.headers),
          input.integration,
          input.operation,
          input.requestOptions
        );
        const parsed = input.read(json);
        if (!parsed.token) {
          return yield* failIntegration(input.integration, input.operation, parsed.message ?? input.missingMessage);
        }
        return { token: parsed.token, expiresInSeconds: parseExpiresIn(parsed.expiresInSeconds) };
      }),
    });

export const makeProfileConfigOps = <Stored, Config, Input>(
  database: Database["Service"],
  spec: {
    integration: string;
    label: string;
    load: (profileId: string) => Effect.Effect<Stored | null, ConfigError, Database>;
    save: (profileId: string, input: Input) => Effect.Effect<Stored | null, ConfigError, Database>;
    fromStored: (profileId: string, stored: Stored) => Config;
    fromEnv: (profileId: string) => Config | null;
    empty: (profileId: string) => Config;
  }
) => {
  const runDb = provideDatabase(database);
  const getEffective = Effect.fnUntraced(function* (profileId: string) {
    const stored = yield* runDb(spec.load(profileId));
    return stored ? spec.fromStored(profileId, stored) : (spec.fromEnv(profileId) ?? spec.empty(profileId));
  });
  const save = Effect.fnUntraced(function* (profileId: string, input: Input) {
    const stored = yield* runDb(spec.save(profileId, input));
    if (!stored) {
      return yield* failIntegration(spec.integration, "saveConfig", `Failed to save ${spec.label} config.`);
    }
    return spec.fromStored(profileId, stored);
  });
  return { getEffective, save };
};
