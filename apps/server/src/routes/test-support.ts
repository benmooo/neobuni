import type { Context, EffectRuntime } from "@neobuni/api/context";
import { AdapterError } from "@neobuni/contracts";
import { ORPCError } from "@orpc/server";
import { Effect, type Layer, ManagedRuntime } from "effect";

export interface TestRuntime {
  readonly dispose: () => Promise<void>;
  readonly run: <A, E, R>(effect: Effect.Effect<A, E, R>) => Promise<A>;
  readonly runtime: EffectRuntime;
}

export const createEffectRuntime = <R>(layer: Layer.Layer<R>): TestRuntime => {
  const managed = ManagedRuntime.make(layer as Layer.Layer<R, never, never>);
  const run = <A, E, R2>(effect: Effect.Effect<A, E, R2>): Promise<A> => managed.runPromise(effect as Effect.Effect<A, E, never>);
  return {
    dispose: () => managed.dispose(),
    run,
    runtime: { runPromise: run },
  };
};

export const withEffectRuntime = <R, A, E>(layer: Layer.Layer<R>, body: (harness: TestRuntime) => Effect.Effect<A, E>): Effect.Effect<A, E> =>
  Effect.gen(function* () {
    const harness = createEffectRuntime(layer);
    return yield* Effect.ensuring(
      body(harness),
      Effect.tryPromise({
        try: () => harness.dispose(),
        catch: (cause) => new AdapterError({ operation: "disposeTestRuntime", cause }),
      }).pipe(Effect.orDie)
    );
  });

export const createTestContext = (profileId: string, runtime: EffectRuntime): Context => ({
  profile: { id: profileId } as never,
  profileId,
  runtime,
  session: {
    session: { id: "session-1" },
    user: { id: "user-1" },
  } as never,
  userId: "user-1",
});

export const captureOrpcError = async (run: () => Promise<unknown>): Promise<ORPCError<string, unknown>> => {
  try {
    await run();
  } catch (error) {
    if (error instanceof ORPCError) {
      return error;
    }

    throw error;
  }

  throw new Error("Expected procedure call to fail.");
};
