import { toolDefinition } from "@tanstack/ai";
import { Effect, Schema } from "effect";

const citationFields = {
  chapter: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200))),
  locator: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(300))),
  page: Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
  pageEnd: Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
};
export const knowledgeCitationSchema = Schema.Struct(citationFields);
export const searchKnowledgeInputSchema = Schema.Struct({
  query: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(300)),
  limit: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(10)).pipe(Schema.withDecodingDefault(Effect.succeed(5))),
  documentTitle: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200))),
});
export const searchKnowledgeOutputSchema = Schema.Struct({
  query: Schema.Trim.check(Schema.isMinLength(1)),
  count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  items: Schema.Array(
    Schema.Struct({
      ...citationFields,
      chunkId: Schema.Trim.check(Schema.isMinLength(1)),
      chunkIndex: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
      documentId: Schema.Trim.check(Schema.isMinLength(1)),
      documentTitle: Schema.Trim.check(Schema.isMinLength(1)),
      score: Schema.Finite,
      text: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(4000)),
    })
  ),
});
export const searchKnowledgeDef = toolDefinition({
  name: "search_knowledge",
  description:
    "Search the user's ingested textbooks, notes and saved pages. Use this before saying you cannot access files, and before guessing a chapter or page number. Cite results with the returned locator (for example 第2章 p.34-35).",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(searchKnowledgeInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(searchKnowledgeOutputSchema)),
});
export const listKnowledgeInputSchema = Schema.Struct({
  limit: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(50)).pipe(Schema.withDecodingDefault(Effect.succeed(20))),
});
export const listKnowledgeOutputSchema = Schema.Struct({
  count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  documents: Schema.Array(
    Schema.Struct({
      id: Schema.Trim.check(Schema.isMinLength(1)),
      title: Schema.Trim.check(Schema.isMinLength(1)),
      sourceType: Schema.Trim.check(Schema.isMinLength(1)),
      trustLevel: Schema.Trim.check(Schema.isMinLength(1)),
      chunkCount: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
      updatedAt: Schema.Trim.check(Schema.isMinLength(1)),
    })
  ),
});
export const listKnowledgeDef = toolDefinition({
  name: "list_knowledge",
  description:
    "List the documents in the user's knowledge base (textbooks, notes, saved pages) with their chunk counts. Use this when the user asks what material you can read.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(listKnowledgeInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(listKnowledgeOutputSchema)),
});
export type ListKnowledgeInput = typeof listKnowledgeInputSchema.Type;
export type ListKnowledgeOutput = typeof listKnowledgeOutputSchema.Type;
export type SearchKnowledgeInput = typeof searchKnowledgeInputSchema.Type;
export type SearchKnowledgeOutput = typeof searchKnowledgeOutputSchema.Type;
