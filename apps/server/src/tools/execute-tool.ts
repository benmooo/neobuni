import type { Infer } from "@neobuni/contracts";
import { NotFoundError, ValidationError } from "@neobuni/contracts";
import { appendEvent } from "@neobuni/db";
import { Effect, Schema } from "effect";

import type { ServerToolContext } from "./types";

const executeTool = <A, E, R>(context: ServerToolContext, name: string, effect: Effect.Effect<A, E, R>): Promise<A> =>
  context.runtime.runPromise(
    Effect.gen(function* () {
      yield* Effect.logDebug(`tool.${name}.started`);
      return yield* effect;
    }).pipe(
      Effect.annotateLogs({ profileId: context.profileId, turnId: context.turnId, tool: name }),
      Effect.withSpan(`tool.${name}`, { attributes: { profileId: context.profileId, turnId: context.turnId } }),
      Effect.tap(() => Effect.logDebug(`tool.${name}.completed`)),
      Effect.tapError((error) => Effect.logWarning(`tool.${name}.failed`, error))
    )
  );

const attempt = <A>(run: () => A): Effect.Effect<A, ValidationError> =>
  Effect.try({ try: run, catch: (error) => new ValidationError({ message: error instanceof Error ? error.message : String(error) }) });

const decodeInput = <S extends Schema.Top & Schema.ConstraintDecoder<unknown>>(schema: S, input: unknown): Effect.Effect<Infer<S>, ValidationError> =>
  Schema.decodeUnknownEffect(schema)(input).pipe(
    Effect.map((value) => value as Infer<S>),
    Effect.mapError((error) => new ValidationError({ message: error instanceof Error ? error.message : String(error) }))
  );

const toolHandler =
  <S extends Schema.Top & Schema.ConstraintDecoder<unknown>, A, E, R>(
    context: ServerToolContext,
    name: string,
    schema: S,
    handler: (input: Infer<S>) => Effect.Effect<A, E, R>
  ): ((args: unknown) => Promise<A>) =>
  (args) =>
    executeTool(
      context,
      name,
      Effect.gen(function* () {
        const input = yield* decodeInput(schema, args);
        return yield* handler(input);
      })
    );

const failNotFound = (resource: string, identifier: string | undefined, message: string) => Effect.fail(new NotFoundError({ resource, identifier, message }));

const defineTool = <I extends Schema.Top & Schema.ConstraintDecoder<unknown>, A, E, R, S>(
  context: ServerToolContext,
  def: { readonly name: string; readonly inputSchema: I; readonly server: (execute: (args: unknown) => Promise<A> | A) => S },
  handler: (input: Infer<I>) => Effect.Effect<A, E, R>
): S => def.server(toolHandler(context, def.name, def.inputSchema, handler));

const appendToolEvent = (context: ServerToolContext, type: string, payload: Record<string, unknown>) =>
  appendEvent(context.profileId, type, { conversationId: context.conversationId, turnId: context.turnId, ...payload });

export { appendToolEvent, attempt, decodeInput, defineTool, executeTool, failNotFound, toolHandler };
