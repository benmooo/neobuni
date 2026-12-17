import { Schema } from "effect";

const runtimeSurfaceSchema = Schema.Literals(["chat_private", "chat_public_safe", "task_run_private", "task_run_public_safe"]);

const surfaceResponseVisibilitySchema = Schema.Literals(["private", "group"]);

const surfacePolicySchema = Schema.Struct({
  surface: runtimeSurfaceSchema,
  allowMemoryRecall: Schema.Boolean,
  allowMemoryWrite: Schema.Boolean,
  allowAutobiographicalContext: Schema.Boolean,
  allowScheduleMutation: Schema.Boolean,
  toolAllowlist: Schema.NullOr(Schema.mutable(Schema.Array(Schema.Trim.check(Schema.isMinLength(1))))),
  responseVisibility: surfaceResponseVisibilitySchema,
});

export { runtimeSurfaceSchema, surfacePolicySchema, surfaceResponseVisibilitySchema };

export type RuntimeSurface = typeof runtimeSurfaceSchema.Type;
export type SurfacePolicy = typeof surfacePolicySchema.Type;
export type SurfaceResponseVisibility = typeof surfaceResponseVisibilitySchema.Type;
