import { idSchema, isoDateTimeSchema } from "../platform/common/base";
import { array, defaulted, type Infer, literals, nullable, nullableOptional, Schema, standardSchema, trimmedString } from "../schema";

const nonNegativeIntSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

const knowledgeDocumentScopeSchema = standardSchema(literals(["profile", "global"]));

const knowledgeDocumentTrustLevelSchema = standardSchema(literals(["imported", "curated", "system"]));

const knowledgeDocumentCreateSchema = standardSchema(
  Schema.Struct({
    title: trimmedString({ min: 1, max: 200 }),
    content: trimmedString({ min: 1 }),
    sourceType: defaulted(trimmedString({ min: 1 }), "manual"),
    sourceUri: nullableOptional(trimmedString({ min: 1 })),
    scope: defaulted(knowledgeDocumentScopeSchema, "profile"),
    trustLevel: defaulted(knowledgeDocumentTrustLevelSchema, "imported"),
  })
);

const knowledgeDocumentSummaryFields = {
  id: idSchema,
  profileId: nullable(idSchema),
  scope: knowledgeDocumentScopeSchema,
  title: Schema.String,
  sourceType: Schema.String,
  sourceUri: nullable(Schema.String),
  trustLevel: knowledgeDocumentTrustLevelSchema,
  status: Schema.String,
  checksum: nullable(Schema.String),
  chunkCount: nonNegativeIntSchema,
  factCount: nonNegativeIntSchema,
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
} satisfies Schema.Struct.Fields;

const knowledgeDocumentSummarySchema = standardSchema(Schema.Struct(knowledgeDocumentSummaryFields));

const knowledgeChunkSchema = standardSchema(
  Schema.Struct({
    id: idSchema,
    documentId: idSchema,
    chunkIndex: nonNegativeIntSchema,
    content: Schema.String,
    keywords: array(Schema.String),
    tokenCount: nonNegativeIntSchema,
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
  })
);

const knowledgeFactSchema = standardSchema(
  Schema.Struct({
    id: idSchema,
    documentId: idSchema,
    chunkId: nullable(idSchema),
    subject: Schema.String,
    predicate: Schema.String,
    object: Schema.String,
    confidence: Schema.Finite,
    createdAt: isoDateTimeSchema,
  })
);

const knowledgeDocumentDetailSchema = standardSchema(
  Schema.Struct({
    ...knowledgeDocumentSummaryFields,
    chunks: array(knowledgeChunkSchema),
    facts: array(knowledgeFactSchema),
  })
);

const knowledgeDocumentIngestResultSchema = standardSchema(
  Schema.Struct({
    documentId: idSchema,
    created: Schema.Boolean,
    chunkCount: nonNegativeIntSchema,
    factCount: nonNegativeIntSchema,
  })
);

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

export type KnowledgeDocumentCreateInput = Infer<typeof knowledgeDocumentCreateSchema>;
export type KnowledgeDocumentSummary = Infer<typeof knowledgeDocumentSummarySchema>;
export type KnowledgeChunk = Infer<typeof knowledgeChunkSchema>;
export type KnowledgeFact = Infer<typeof knowledgeFactSchema>;
export type KnowledgeDocumentDetail = Infer<typeof knowledgeDocumentDetailSchema>;
export type KnowledgeDocumentIngestResult = Infer<typeof knowledgeDocumentIngestResultSchema>;
