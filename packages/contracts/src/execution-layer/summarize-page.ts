import { toolDefinition } from "@tanstack/ai";
import { Effect, Schema } from "effect";
import { urlSchema } from "../platform/common/base";

import * as m from "./web-shared";
export const summarizePageInputSchema = Schema.Struct({
  url: urlSchema,
  goal: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(1000))),
  length: m.webSummaryLengthSchema.pipe(Schema.withDecodingDefault(Effect.succeed("medium"))),
});
const { url, finalUrl, title, siteName, publishedAt } = m.webPageDocumentSchema.fields;
export const summarizePageOutputSchema = Schema.Struct({
  document: Schema.Struct({ url, finalUrl, title, siteName, publishedAt }),
  summary: Schema.Trim.check(Schema.isMinLength(1)),
  notes: Schema.Array(Schema.Trim.check(Schema.isMinLength(1))),
});
export const summarizePageDef = toolDefinition({
  name: "summarize_page",
  description:
    "Open one page and return a concise grounded summary. Use this when the user wants the key points of a URL before deciding whether to inspect or save it.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(summarizePageInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(summarizePageOutputSchema)),
});
export type SummarizePageInput = typeof summarizePageInputSchema.Type;
export type SummarizePageOutput = typeof summarizePageOutputSchema.Type;
