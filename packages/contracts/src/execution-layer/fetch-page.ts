import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";
import { urlSchema } from "../platform/common/base";

import * as m from "./web-shared";
export const fetchPageInputSchema = Schema.Struct({ url: urlSchema });
export const fetchPageOutputSchema = Schema.Struct({
  provider: m.webProviderSchema,
  document: m.webPageDocumentSchema,
});
export const fetchPageDef = toolDefinition({
  name: "fetch_page",
  description:
    "Fetch and normalize one web page into clean content plus metadata. Use this before saving a page to knowledge or before asking for detailed content analysis.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(fetchPageInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(fetchPageOutputSchema)),
});
export type FetchPageInput = typeof fetchPageInputSchema.Type;
export type FetchPageOutput = typeof fetchPageOutputSchema.Type;
