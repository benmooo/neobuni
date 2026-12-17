import { toolDefinition } from "@tanstack/ai";
import { Effect, Schema } from "effect";

import * as m from "./web-shared";
export const searchWebInputSchema = Schema.Struct({
  query: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(300)),
  domain: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200))),
  limit: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(10)).pipe(Schema.withDecodingDefault(Effect.succeed(5))),
});
export const searchWebOutputSchema = Schema.Struct({
  provider: m.webProviderSchema,
  query: Schema.Trim.check(Schema.isMinLength(1)),
  count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  items: Schema.Array(m.webSearchResultItemSchema),
});
export const searchWebDef = toolDefinition({
  name: "search_web",
  description:
    "Search the public web for candidate pages about a topic. Use this when the user wants sources or URLs to inspect next. It returns result candidates only, not full page content.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(searchWebInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(searchWebOutputSchema)),
});
export type SearchWebInput = typeof searchWebInputSchema.Type;
export type SearchWebOutput = typeof searchWebOutputSchema.Type;
