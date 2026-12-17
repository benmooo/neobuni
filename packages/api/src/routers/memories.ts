import { boundedString, literals, memoryCreateSchema, memoryTypeSchema, memoryUpdateSchema, optional, Schema, standardSchema } from "@neobuni/contracts";
import { appendEvent, createMemory, deleteMemory, deleteMemoryEmbedding, getMemory, listMemories, updateMemory } from "@neobuni/db";
import { Effect } from "effect";

import { notFound, procedureWithInput, requireOwned, routesFor } from "./shared";

const memoriesRoute = routesFor(["Memories"]);
const memoryIdInput = standardSchema(Schema.Struct({ memoryId: boundedString({ min: 1 }) }));
const memoryListInput = standardSchema(Schema.Struct({ type: optional(memoryTypeSchema), unresolved: optional(literals(["true", "false"])) }));
const memoryUpdateInput = standardSchema(Schema.Struct({ ...memoryIdInput.fields, ...memoryUpdateSchema.fields }));
const requireMemory = (profileId: string, memoryId: string) => requireOwned(getMemory(memoryId), profileId, "memory", memoryId, "Memory not found");

export const memoriesRouter = {
  list: procedureWithInput(
    "memories.list",
    memoriesRoute("GET", "/memories", "List memories", "Return stored memories for the current profile, optionally filtered by type or unresolved flag."),
    memoryListInput,
    (input, context) =>
      listMemories(context.profileId, { type: input.type, unresolved: input.unresolved === undefined ? undefined : input.unresolved === "true" })
  ),
  get: procedureWithInput(
    "memories.get",
    memoriesRoute("GET", "/memories/{memoryId}", "Get a memory", "Return one memory owned by the current profile, or 404 when it does not exist."),
    memoryIdInput,
    (input, context) => requireMemory(context.profileId, input.memoryId)
  ),
  create: procedureWithInput(
    "memories.create",
    memoriesRoute("POST", "/memories", "Create a memory", "Store a memory for the current profile and record a creation event."),
    memoryCreateSchema,
    (input, context) =>
      createMemory(context.profileId, { ...input, keywords: [...input.keywords] }).pipe(
        Effect.tap((memory) => appendEvent(context.profileId, "memory.created", { memoryId: memory.id, type: memory.type }))
      )
  ),
  update: procedureWithInput(
    "memories.update",
    memoriesRoute(
      "PATCH",
      "/memories/{memoryId}",
      "Update a memory",
      "Patch a memory's content, classification, or lifecycle status and record an update event."
    ),
    memoryUpdateInput,
    (input, context) => {
      const { memoryId, ...payload } = input;
      return requireMemory(context.profileId, memoryId).pipe(
        Effect.flatMap(() => updateMemory(memoryId, { ...payload, keywords: [...payload.keywords] })),
        Effect.flatMap((memory) => (memory ? Effect.succeed(memory) : Effect.fail(notFound("memory", memoryId, "Memory not found")))),
        Effect.tap(() => appendEvent(context.profileId, "memory.updated", { memoryId }))
      );
    }
  ),
  remove: procedureWithInput(
    "memories.remove",
    memoriesRoute("DELETE", "/memories/{memoryId}", "Delete a memory", "Delete a memory and its embedding row, then record a deletion event."),
    memoryIdInput,
    (input, context) =>
      requireMemory(context.profileId, input.memoryId).pipe(
        Effect.tap(() => deleteMemory(input.memoryId)),
        Effect.tap(() => deleteMemoryEmbedding(input.memoryId).pipe(Effect.ignore)),
        Effect.tap(() => appendEvent(context.profileId, "memory.deleted", { memoryId: input.memoryId })),
        Effect.as({ id: input.memoryId })
      )
  ),
};
