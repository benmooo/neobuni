import { ConflictError, ForbiddenError, NotFoundError } from "@neobuni/contracts";
import { type HTTPMethod, type HTTPPath, ORPCError, type Route } from "@orpc/server";
import { Effect, Schema } from "effect";

import type { Context } from "../context";
import { protectedProcedure } from "../index";
import { run } from "../run";

export interface ProtectedContext extends Context {
  readonly profile: NonNullable<Context["profile"]>;
  readonly profileId: string;
  readonly session: NonNullable<Context["session"]>;
  readonly userId: string;
}

export const routesFor =
  (tags: string[]) =>
  (method: HTTPMethod, path: HTTPPath, summary: string, description: string): Route => ({ method, path, summary, description, tags });

export const notFound = (resource: string, identifier: string, message: string) => new NotFoundError({ resource, identifier, message });

export const conflict = (resource: string, message: string) => new ConflictError({ resource, message });

export const forbidden = (message: string) => new ForbiddenError({ message });

export const unprocessable = (message: string) => Effect.fail(new ORPCError("UNPROCESSABLE_CONTENT", { message }));

export const requirePresent = <T, E, R>(
  load: Effect.Effect<T | null, E, R>,
  resource: string,
  identifier: string,
  message: string
): Effect.Effect<T, E | NotFoundError, R> =>
  Effect.flatMap(load, (value) => (value ? Effect.succeed(value) : Effect.fail(notFound(resource, identifier, message))));

export const requireOwned = <T extends { readonly profileId: string }, E, R>(
  load: Effect.Effect<T | null, E, R>,
  profileId: string,
  resource: string,
  identifier: string,
  message: string
): Effect.Effect<T, E | NotFoundError, R> =>
  Effect.flatMap(load, (value) => (value && value.profileId === profileId ? Effect.succeed(value) : Effect.fail(notFound(resource, identifier, message))));

const handleEffect = <A, E, R>(name: string, context: Context, effect: Effect.Effect<A, E, R>): Promise<A> =>
  run(
    context.runtime,
    effect.pipe(
      Effect.annotateLogs({ profileId: context.profileId }),
      Effect.withSpan(`api.${name}`, {
        attributes: { profileId: context.profileId },
      })
    )
  );

export const procedure = <A, E, R>(name: string, meta: Route, handle: (context: ProtectedContext) => Effect.Effect<A, E, R>) =>
  protectedProcedure.route(meta).handler(({ context }) => handleEffect(name, context, handle(context as ProtectedContext)));

export const procedureWithInput = <S extends Schema.Top, A, E, R>(
  name: string,
  meta: Route,
  schema: S,
  handle: (input: S["Type"], context: ProtectedContext) => Effect.Effect<A, E, R>
) =>
  protectedProcedure
    .route(meta)
    .input(Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(schema as unknown as Schema.ConstraintDecoder<unknown>)))
    .handler(({ context, input }) => handleEffect(name, context, handle(input as S["Type"], context as ProtectedContext)));
