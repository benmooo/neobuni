import { Effect, Schema } from "effect";
import { isoDateTimeSchema } from "../platform/common/base";

const memoryTypeSchema = Schema.Literals(["event", "thought", "preference", "fact", "task"]);
const memoryClassSchema = Schema.Literals(["episodic", "semantic", "task"]);
const memoryStatusSchema = Schema.Literals(["active", "done", "superseded", "archived"]);
const memorySourceKindSchema = Schema.Literals(["digest", "manual", "chat_tool", "conflict_resolution", "imported", "learned"]);

const importanceSchema = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1));

const memoryCreateFields = {
  content: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(8000)),
  type: memoryTypeSchema,
  keywords: Schema.mutable(Schema.Array(Schema.Trim.check(Schema.isMinLength(1))))
    .check(Schema.isMaxLength(10))
    .pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  importance: importanceSchema.pipe(Schema.withDecodingDefault(Effect.succeed(0.5))),
  sourceStartTs: Schema.NullOr(isoDateTimeSchema).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
  sourceEndTs: Schema.NullOr(isoDateTimeSchema).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
  unresolved: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  conversationId: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
  episodeId: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
  memoryClass: Schema.optional(memoryClassSchema),
  status: memoryStatusSchema.pipe(Schema.withDecodingDefault(Effect.succeed("active"))),
  sourceKind: memorySourceKindSchema.pipe(Schema.withDecodingDefault(Effect.succeed("manual"))),
} satisfies Schema.Struct.Fields;

const memoryCreateSchema = Schema.Struct(memoryCreateFields);

const memoryUpdateSchema = Schema.Struct({
  content: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(8000))),
  type: Schema.optional(memoryTypeSchema),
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
});

const memorySchema = Schema.Struct({
  ...memoryCreateFields,
  id: Schema.String,
  profileId: Schema.String,
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});

const memorySearchSchema = Schema.Struct({
  query: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(2000)),
  keywords: Schema.Array(Schema.Trim.check(Schema.isMinLength(1)))
    .check(Schema.isMaxLength(10))
    .pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  limit: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(20)).pipe(Schema.withDecodingDefault(Effect.succeed(5))),
});

const memoryDigestSchema = Schema.Struct({
  conversationId: Schema.Trim.check(Schema.isMinLength(1)),
});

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

export type MemoryType = typeof memoryTypeSchema.Type;
export type MemoryClass = typeof memoryClassSchema.Type;
export type MemoryStatus = typeof memoryStatusSchema.Type;
export type MemorySourceKind = typeof memorySourceKindSchema.Type;
export type Memory = typeof memorySchema.Type;
