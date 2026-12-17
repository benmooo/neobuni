import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";
import * as news from "./news-shared";

export const listNewsBriefsInputSchema = Schema.Struct({});
export const listNewsBriefsOutputSchema = Schema.Struct({
  count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  items: Schema.Array(news.newsBriefSchema),
});
export const listNewsBriefsDef = toolDefinition({
  name: "list_news_briefs",
  description:
    "List Buni's curated multi-source news briefs. Use this when the user asks for a default AI, tech, or China brief instead of naming a single source.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(listNewsBriefsInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(listNewsBriefsOutputSchema)),
});
export type ListNewsBriefsInput = typeof listNewsBriefsInputSchema.Type;
export type ListNewsBriefsOutput = typeof listNewsBriefsOutputSchema.Type;
