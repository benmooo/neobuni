import { Context, Effect, Layer, Option } from "effect";

interface BackgroundTasksShape {
  readonly fork: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<void, never, R>;
}

export class BackgroundTasks extends Context.Service<BackgroundTasks, BackgroundTasksShape>()("@neobuni/server/BackgroundTasks") {
  static readonly layer: Layer.Layer<BackgroundTasks> = Layer.effect(
    BackgroundTasks,
    Effect.gen(function* () {
      const scope = yield* Effect.scope;
      return BackgroundTasks.of({
        fork: (effect) => Effect.forkIn(effect, scope).pipe(Effect.asVoid),
      });
    })
  );
}

export const forkBackgroundTask = <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<void, never, R> =>
  Effect.serviceOption(BackgroundTasks).pipe(
    Effect.flatMap((tasks) => (Option.isSome(tasks) ? tasks.value.fork(effect) : Effect.forkDetach(effect).pipe(Effect.asVoid)))
  );
