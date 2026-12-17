import { toolDefinition } from "@tanstack/ai";
import { Effect, Schema } from "effect";
import { urlSchema } from "../platform/common/base";

export const savePageToKnowledgeInputSchema = Schema.Struct({
  url: urlSchema,
  title: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200))),
  trustLevel: Schema.Literals(["imported", "curated"]).pipe(Schema.withDecodingDefault(Effect.succeed("imported"))),
});
export const savePageToKnowledgeOutputSchema = Schema.Struct({
  saved: Schema.Boolean,
  documentId: Schema.Trim.check(Schema.isMinLength(1)),
  created: Schema.Boolean,
  chunkCount: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  factCount: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  sourceUri: urlSchema,
  note: Schema.optional(Schema.Trim.check(Schema.isMinLength(1))),
});
export const savePageToKnowledgeDef = toolDefinition({
  name: "save_page_to_knowledge",
  description:
    "Fetch a web page, normalize it, and ingest it into Buni knowledge. Use this when the user explicitly wants to keep a page as reusable world knowledge.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(savePageToKnowledgeInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(savePageToKnowledgeOutputSchema)),
});
export type SavePageToKnowledgeInput = typeof savePageToKnowledgeInputSchema.Type;
export type SavePageToKnowledgeOutput = typeof savePageToKnowledgeOutputSchema.Type;
