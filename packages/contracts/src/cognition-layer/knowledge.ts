import { Effect, Schema } from "effect";
import { idSchema, isoDateTimeSchema } from "../platform/common/base";

const nonNegativeIntSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

const knowledgeDocumentScopeSchema = Schema.Literals(["profile", "global"]);

const knowledgeDocumentTrustLevelSchema = Schema.Literals(["imported", "curated", "system"]);

const knowledgeDocumentCreateSchema = Schema.Struct({
  title: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  content: Schema.Trim.check(Schema.isMinLength(1)),
  sourceType: Schema.Trim.check(Schema.isMinLength(1)).pipe(Schema.withDecodingDefault(Effect.succeed("manual"))),
  sourceUri: Schema.optional(Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1)))),
  scope: knowledgeDocumentScopeSchema.pipe(Schema.withDecodingDefault(Effect.succeed("profile"))),
  trustLevel: knowledgeDocumentTrustLevelSchema.pipe(Schema.withDecodingDefault(Effect.succeed("imported"))),
});

const knowledgeDocumentSummaryFields = {
  id: idSchema,
  profileId: Schema.NullOr(idSchema),
  scope: knowledgeDocumentScopeSchema,
  title: Schema.String,
  sourceType: Schema.String,
  sourceUri: Schema.NullOr(Schema.String),
  trustLevel: knowledgeDocumentTrustLevelSchema,
  status: Schema.String,
  checksum: Schema.NullOr(Schema.String),
  chunkCount: nonNegativeIntSchema,
  factCount: nonNegativeIntSchema,
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
} satisfies Schema.Struct.Fields;

const knowledgeDocumentSummarySchema = Schema.Struct(knowledgeDocumentSummaryFields);

const knowledgeChunkSchema = Schema.Struct({
  id: idSchema,
  documentId: idSchema,
  chunkIndex: nonNegativeIntSchema,
  content: Schema.String,
  keywords: Schema.mutable(Schema.Array(Schema.String)),
  tokenCount: nonNegativeIntSchema,
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});

const knowledgeFactSchema = Schema.Struct({
  id: idSchema,
  documentId: idSchema,
  chunkId: Schema.NullOr(idSchema),
  subject: Schema.String,
  predicate: Schema.String,
  object: Schema.String,
  confidence: Schema.Finite,
  createdAt: isoDateTimeSchema,
});

const knowledgeDocumentDetailSchema = Schema.Struct({
  ...knowledgeDocumentSummaryFields,
  chunks: Schema.Array(knowledgeChunkSchema),
  facts: Schema.Array(knowledgeFactSchema),
});

const knowledgeDocumentIngestResultSchema = Schema.Struct({
  documentId: idSchema,
  created: Schema.Boolean,
  chunkCount: nonNegativeIntSchema,
  factCount: nonNegativeIntSchema,
});

export {
  knowledgeChunkSchema,
  knowledgeDocumentCreateSchema,
  knowledgeDocumentDetailSchema,
  knowledgeDocumentIngestResultSchema,
  knowledgeDocumentScopeSchema,
  knowledgeDocumentSummarySchema,
  knowledgeDocumentTrustLevelSchema,
  knowledgeFactSchema,
};

export type KnowledgeDocumentCreateInput = typeof knowledgeDocumentCreateSchema.Type;
export type KnowledgeDocumentSummary = typeof knowledgeDocumentSummarySchema.Type;
export type KnowledgeChunk = typeof knowledgeChunkSchema.Type;
export type KnowledgeFact = typeof knowledgeFactSchema.Type;
export type KnowledgeDocumentDetail = typeof knowledgeDocumentDetailSchema.Type;
export type KnowledgeDocumentIngestResult = typeof knowledgeDocumentIngestResultSchema.Type;
