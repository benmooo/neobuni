import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";
import { urlSchema } from "../platform/common/base";

import * as m from "./web-shared";
export const extractPageInputSchema = Schema.Struct({
  url: urlSchema,
  instruction: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(2000)),
  schema: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
});
export const extractPageOutputSchema = Schema.Struct({
  provider: m.webProviderSchema,
  document: m.webPageDocumentSchema,
  data: Schema.Unknown,
  generatedSchema: Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)),
});
export const extractPageDef = toolDefinition({
  name: "extract_page",
  description:
    "Extract structured JSON from a single web page. Use this when the user wants fields, entities, pricing tables, timelines, or other structured information from a URL.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(extractPageInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(extractPageOutputSchema)),
});
export type ExtractPageInput = typeof extractPageInputSchema.Type;
export type ExtractPageOutput = typeof extractPageOutputSchema.Type;
