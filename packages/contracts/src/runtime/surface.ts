import { array, type Infer, literals, nullable, Schema, standardSchema, trimmedString } from "../schema";

const runtimeSurfaceSchema = standardSchema(literals(["chat_private", "chat_public_safe", "task_run_private", "task_run_public_safe"]));

const surfaceResponseVisibilitySchema = standardSchema(literals(["private", "group"]));

const surfacePolicySchema = standardSchema(
  Schema.Struct({
    surface: runtimeSurfaceSchema,
    allowMemoryRecall: Schema.Boolean,
    allowMemoryWrite: Schema.Boolean,
    allowAutobiographicalContext: Schema.Boolean,
    allowScheduleMutation: Schema.Boolean,
    toolAllowlist: nullable(array(trimmedString({ min: 1 }))),
    responseVisibility: surfaceResponseVisibilitySchema,
  })
);

export { runtimeSurfaceSchema, surfacePolicySchema, surfaceResponseVisibilitySchema };

export type RuntimeSurface = Infer<typeof runtimeSurfaceSchema>;
export type SurfacePolicy = Infer<typeof surfacePolicySchema>;
export type SurfaceResponseVisibility = Infer<typeof surfaceResponseVisibilitySchema>;
