import { describe, expect, it } from "@effect/vitest";
import {
  ConflictError,
  DbError,
  ForbiddenError,
  NoActiveProfileError,
  NotFoundError,
  ProviderTimeoutError,
  ScheduleConflictError,
  UnauthorizedError,
  ValidationError,
} from "@neobuni/contracts";
import { ORPCError } from "@orpc/server";
import { Effect } from "effect";

import type { EffectRuntime } from "./context";
import { run, toORPCError } from "./run";

const makeRuntime = (): EffectRuntime => ({
  runPromise: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.runPromise(effect as Effect.Effect<A, E, never>),
});

describe("toORPCError", () => {
  it("passes through existing ORPCError instances", () => {
    const error = new ORPCError("NOT_FOUND", { message: "Missing" });

    expect(toORPCError(error)).toBe(error);
  });

  it("maps UnauthorizedError to UNAUTHORIZED", () => {
    const mapped = toORPCError(new UnauthorizedError({ message: "Sign in" }));

    expect(mapped).toBeInstanceOf(ORPCError);
    expect(mapped.code).toBe("UNAUTHORIZED");
  });

  it("maps NoActiveProfileError to FORBIDDEN", () => {
    const mapped = toORPCError(new NoActiveProfileError({ message: "No profile" }));

    expect(mapped).toBeInstanceOf(ORPCError);
    expect(mapped.code).toBe("FORBIDDEN");
    expect(mapped.message).toBe("No active profile available");
  });

  it("maps ForbiddenError to FORBIDDEN with its message", () => {
    const mapped = toORPCError(new ForbiddenError({ message: "Cannot delete this document" }));

    expect(mapped).toBeInstanceOf(ORPCError);
    expect(mapped.code).toBe("FORBIDDEN");
    expect(mapped.message).toBe("Cannot delete this document");
  });

  it("maps NotFoundError to NOT_FOUND with its message", () => {
    const mapped = toORPCError(
      new NotFoundError({
        resource: "goal",
        identifier: "goal-1",
        message: "Goal not found",
      })
    );

    expect(mapped).toBeInstanceOf(ORPCError);
    expect(mapped.code).toBe("NOT_FOUND");
    expect(mapped.message).toBe("Goal not found");
  });

  it("maps ConflictError to CONFLICT with its message", () => {
    const mapped = toORPCError(
      new ConflictError({
        resource: "action_run",
        message: "Action run can no longer be cancelled",
      })
    );

    expect(mapped).toBeInstanceOf(ORPCError);
    expect(mapped.code).toBe("CONFLICT");
    expect(mapped.message).toBe("Action run can no longer be cancelled");
  });

  it("maps ValidationError to BAD_REQUEST with its message", () => {
    const mapped = toORPCError(new ValidationError({ message: "Invalid input" }));

    expect(mapped).toBeInstanceOf(ORPCError);
    expect(mapped.code).toBe("BAD_REQUEST");
    expect(mapped.message).toBe("Invalid input");
  });

  it("maps DbError to INTERNAL_SERVER_ERROR", () => {
    const mapped = toORPCError(new DbError({ operation: "listGoals", cause: new Error("disk full") }));

    expect(mapped).toBeInstanceOf(ORPCError);
    expect(mapped.code).toBe("INTERNAL_SERVER_ERROR");
    expect(mapped.message).toBe("Database operation failed");
  });

  it("maps ScheduleConflictError to CONFLICT", () => {
    const mapped = toORPCError(
      new ScheduleConflictError({
        scheduleId: "schedule-1",
        scheduledFor: "2026-01-01T00:00:00.000Z",
        message: "Schedule already materialized",
      })
    );

    expect(mapped).toBeInstanceOf(ORPCError);
    expect(mapped.code).toBe("CONFLICT");
    expect(mapped.message).toBe("Schedule already materialized");
  });

  it("maps upstream provider failures to BAD_GATEWAY without leaking details", () => {
    const mapped = toORPCError(
      new ProviderTimeoutError({
        provider: "openai",
        operation: "createChatCompletion",
        message: "Request timed out after 30000ms",
        timeoutMs: 30_000,
      })
    );

    expect(mapped).toBeInstanceOf(ORPCError);
    expect(mapped.code).toBe("BAD_GATEWAY");
    expect(mapped.message).toBe("Upstream service failed");
  });

  it("maps unknown errors to INTERNAL_SERVER_ERROR", () => {
    const mapped = toORPCError(new Error("Unexpected failure"));

    expect(mapped).toBeInstanceOf(ORPCError);
    expect(mapped.code).toBe("INTERNAL_SERVER_ERROR");
    expect(mapped.message).toBe("Unexpected failure");
  });
});

describe("run", () => {
  it("returns successful effect values through the runtime", async () => {
    const runtime = makeRuntime();

    await expect(run(runtime, Effect.succeed("ok"))).resolves.toBe("ok");
  });

  it("maps domain failures at the runtime edge", async () => {
    const runtime = makeRuntime();

    await expect(
      run(
        runtime,
        Effect.fail(
          new NotFoundError({
            resource: "conversation",
            identifier: "conversation-1",
            message: "Conversation not found",
          })
        )
      )
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "Conversation not found",
    });
  });
});
