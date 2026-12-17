import type { EffectRuntime } from "@neobuni/api/context";
import { AdapterError } from "@neobuni/contracts";
import { type Database, ensureSchema } from "@neobuni/db";
import { Effect, Layer, ManagedRuntime } from "effect";

import { seedProfile, setupTestSchema, testDatabaseLayer } from "../integrations/test-support";
import { ProviderService } from "../providers/ProviderService";
import type { ServerToolContext } from "./types";

interface ToolTestRuntime {
  readonly dispose: () => Promise<void>;
  readonly run: <A, E, R>(effect: Effect.Effect<A, E, R>) => Promise<A>;
  readonly runtime: EffectRuntime;
}

const makeRuntime = <R>(layer: Layer.Layer<R>): ToolTestRuntime => {
  const managed = ManagedRuntime.make(layer as Layer.Layer<R, never, never>);
  const run = <A, E, R2>(effect: Effect.Effect<A, E, R2>): Promise<A> => managed.runPromise(effect as Effect.Effect<A, E, never>);
  return {
    run,
    runtime: { runPromise: <A, E, R2>(effect: Effect.Effect<A, E, R2>) => managed.runPromise(effect as Effect.Effect<A, E, never>) },
    dispose: () => managed.dispose(),
  };
};

const setupTestDatabase = (run: <A, E>(effect: Effect.Effect<A, E, Database>) => Promise<A>) =>
  Effect.tryPromise({
    try: async () => {
      await run(setupTestSchema);
      await run(ensureSchema);
      await run(seedProfile("profile-1"));
    },
    catch: (cause) => new AdapterError({ operation: "setupTestDatabase", cause }),
  }).pipe(Effect.orDie);

const executeOf = <Args, Result>(tool: { execute?: (args: Args) => Result | Promise<Result> }) => {
  const fn = tool.execute;
  if (!fn) {
    throw new Error("Expected tool.execute.");
  }
  return async (args: Args): Promise<Result> => await fn(args);
};

const createToolContext = (runtime: EffectRuntime, overrides: Partial<ServerToolContext> = {}): ServerToolContext => ({
  abortSignal: new AbortController().signal,
  clientTimezone: "Asia/Shanghai",
  conversationId: "conversation-1",
  defaultTimezone: "Asia/Shanghai",
  embeddingConfig: null,
  profileId: "profile-1",
  profileTimezone: "Asia/Shanghai",
  referenceNow: "2026-06-15T00:00:00.000Z",
  runtime,
  turnId: "turn-1",
  ...overrides,
});

const makeProviderServiceLayer = (overrides: Partial<ProviderService["Service"]> = {}) =>
  Layer.succeed(
    ProviderService,
    ProviderService.of({
      createEmbedding: () => Effect.die("unexpected createEmbedding"),
      createChatCompletion: () => Effect.die("unexpected createChatCompletion"),
      createTextAdapter: () => Effect.die("unexpected createTextAdapter"),
      listOpenCodeModels: () => Effect.die("unexpected listOpenCodeModels"),
      ...overrides,
    })
  );

const withTestRuntime = <R, A, E>(layer: Layer.Layer<R>, body: (harness: ToolTestRuntime) => Effect.Effect<A, E>): Effect.Effect<A, E> =>
  Effect.gen(function* () {
    const harness = makeRuntime(layer);
    return yield* Effect.ensuring(
      body(harness),
      Effect.tryPromise({
        try: () => harness.dispose(),
        catch: (cause) => new AdapterError({ operation: "disposeTestRuntime", cause }),
      }).pipe(Effect.orDie)
    );
  });

const withDatabaseRuntime = <R, A, E>(layer: Layer.Layer<R>, body: (harness: ToolTestRuntime) => Effect.Effect<A, E>): Effect.Effect<A, E> =>
  withTestRuntime(Layer.mergeAll(testDatabaseLayer(), layer) as Layer.Layer<R>, (harness) =>
    Effect.gen(function* () {
      yield* setupTestDatabase(harness.run);
      return yield* body(harness);
    })
  );

export type { ToolTestRuntime };
export { createToolContext, executeOf, makeProviderServiceLayer, makeRuntime, setupTestDatabase, testDatabaseLayer, withDatabaseRuntime, withTestRuntime };
