import {
  AdapterError,
  AuthError,
  ConflictError,
  DbError,
  ForbiddenError,
  HttpDecodeError,
  HttpNetworkError,
  HttpStatusError,
  HttpTimeoutError,
  IntegrationError,
  IntegrationTimeoutError,
  NoActiveProfileError,
  NotFoundError,
  ProviderError,
  ProviderRateLimitError,
  ProviderTimeoutError,
  ScheduleConflictError,
  UnauthorizedError,
  ValidationError,
} from "@neobuni/contracts";
import { ORPCError } from "@orpc/server";
import { Effect } from "effect";

import type { EffectRuntime } from "./context";

const toORPCError = (error: unknown): ORPCError<string, unknown> => {
  if (error instanceof ORPCError) {
    return error;
  }

  if (error instanceof UnauthorizedError) {
    return new ORPCError("UNAUTHORIZED");
  }

  if (error instanceof NoActiveProfileError) {
    return new ORPCError("FORBIDDEN", {
      message: "No active profile available",
    });
  }

  if (error instanceof ForbiddenError) {
    return new ORPCError("FORBIDDEN", { message: error.message });
  }

  if (error instanceof NotFoundError) {
    return new ORPCError("NOT_FOUND", { message: error.message });
  }

  if (error instanceof ConflictError) {
    return new ORPCError("CONFLICT", { message: error.message });
  }

  if (error instanceof ValidationError) {
    return new ORPCError("BAD_REQUEST", { message: error.message });
  }

  if (error instanceof ScheduleConflictError) {
    return new ORPCError("CONFLICT", { message: error.message });
  }

  if (error instanceof DbError) {
    return new ORPCError("INTERNAL_SERVER_ERROR", {
      message: "Database operation failed",
      cause: error,
    });
  }

  if (error instanceof AdapterError) {
    return new ORPCError("INTERNAL_SERVER_ERROR", {
      message: "Adapter operation failed",
      cause: error,
    });
  }

  if (error instanceof AuthError) {
    return new ORPCError("INTERNAL_SERVER_ERROR", {
      message: "Authentication service failed",
      cause: error,
    });
  }

  if (
    error instanceof ProviderError ||
    error instanceof ProviderTimeoutError ||
    error instanceof ProviderRateLimitError ||
    error instanceof IntegrationError ||
    error instanceof IntegrationTimeoutError ||
    error instanceof HttpNetworkError ||
    error instanceof HttpTimeoutError ||
    error instanceof HttpStatusError ||
    error instanceof HttpDecodeError
  ) {
    return new ORPCError("BAD_GATEWAY", {
      message: "Upstream service failed",
      cause: error,
    });
  }

  return new ORPCError("INTERNAL_SERVER_ERROR", {
    message: error instanceof Error ? error.message : "Unexpected error",
    cause: error,
  });
};

export const mapORPCError = <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, ORPCError<string, unknown>, R> =>
  effect.pipe(Effect.mapError(toORPCError));

export const run = <A, E, R>(runtime: EffectRuntime, effect: Effect.Effect<A, E, R>): Promise<A> =>
  runtime.runPromise(effect.pipe(Effect.mapError(toORPCError)));

export { toORPCError };
