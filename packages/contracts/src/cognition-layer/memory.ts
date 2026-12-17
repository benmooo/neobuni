import { array, defaulted, type Infer, isoDateTimeString, literals, nullable, optional, Schema, standardSchema, trimmedString } from "../schema";

const memoryTypeSchema = standardSchema(literals(["event", "thought", "preference", "fact", "task"]));
const memoryClassSchema = standardSchema(literals(["episodic", "semantic", "task"]));
const memoryStatusSchema = standardSchema(literals(["active", "done", "superseded", "archived"]));
const memorySourceKindSchema = standardSchema(literals(["digest", "manual", "chat_tool", "conflict_resolution", "imported", "learned"]));

const importanceSchema = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1));

const memoryCreateFields = {
  content: trimmedString({ min: 1, max: 8000 }),
  type: memoryTypeSchema,
  keywords: defaulted(array(trimmedString({ min: 1 }), { max: 10 }), []),
  importance: defaulted(importanceSchema, 0.5),
  sourceStartTs: defaulted(nullable(isoDateTimeString), null),
  sourceEndTs: defaulted(nullable(isoDateTimeString), null),
  unresolved: defaulted(Schema.Boolean, false),
  conversationId: defaulted(nullable(trimmedString({ min: 1 })), null),
  episodeId: defaulted(nullable(trimmedString({ min: 1 })), null),
  memoryClass: optional(memoryClassSchema),
  status: defaulted(memoryStatusSchema, "active"),
  sourceKind: defaulted(memorySourceKindSchema, "manual"),
} satisfies Schema.Struct.Fields;

const memoryCreateSchema = standardSchema(Schema.Struct(memoryCreateFields));

const memoryUpdateSchema = standardSchema(
  Schema.Struct({
    content: optional(trimmedString({ min: 1, max: 8000 })),
    type: optional(memoryTypeSchema),
    keywords: memoryCreateFields.keywords,
    importance: memoryCreateFields.importance,
    sourceStartTs: memoryCreateFields.sourceStartTs,
    sourceEndTs: memoryCreateFields.sourceEndTs,
    unresolved: memoryCreateFields.unresolved,
    conversationId: memoryCreateFields.conversationId,
    episodeId: memoryCreateFields.episodeId,
    memoryClass: memoryCreateFields.memoryClass,
    status: memoryCreateFields.status,
    sourceKind: memoryCreateFields.sourceKind,
  })
);

const memorySchema = standardSchema(
  Schema.Struct({
    ...memoryCreateFields,
    id: Schema.String,
    profileId: Schema.String,
    createdAt: isoDateTimeString,
    updatedAt: isoDateTimeString,
  })
);

const memorySearchSchema = standardSchema(
  Schema.Struct({
    query: trimmedString({ min: 1, max: 2000 }),
    keywords: defaulted(array(trimmedString({ min: 1 }), { max: 10 }), []),
    limit: defaulted(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(20)), 5),
  })
);

const memoryDigestSchema = standardSchema(
  Schema.Struct({
    conversationId: trimmedString({ min: 1 }),
  })
);

export {
  memoryClassSchema,
  memoryCreateSchema,
  memoryDigestSchema,
  memorySchema,
  memorySearchSchema,
  memorySourceKindSchema,
  memoryStatusSchema,
  memoryTypeSchema,
  memoryUpdateSchema,
};

export type MemoryType = Infer<typeof memoryTypeSchema>;
export type MemoryClass = Infer<typeof memoryClassSchema>;
export type MemoryStatus = Infer<typeof memoryStatusSchema>;
export type MemorySourceKind = Infer<typeof memorySourceKindSchema>;
export type Memory = Infer<typeof memorySchema>;
