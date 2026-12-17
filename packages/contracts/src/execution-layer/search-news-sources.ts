import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";
import * as news from "./news-shared";

export const searchNewsSourcesInputSchema = Schema.Struct({
  query: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120))),
  category: Schema.optional(news.newsSourceCategorySchema),
  enabledOnly: Schema.optional(Schema.Boolean),
  limit: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(100))),
}).check(
  Schema.makeFilter((value) => (value.query !== undefined || value.category !== undefined ? undefined : "search_news_sources requires query or category."))
);
export const searchNewsSourcesOutputSchema = Schema.Struct({
  count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  items: Schema.Array(news.newsSourceSchema),
});
export const searchNewsSourcesDef = toolDefinition({
  name: "search_news_sources",
  description:
    "Search or filter curated NewsNow sources by query text and/or category when the user wants a narrowed browse list, such as finance feeds or domestic news sources. Use list_news_sources for the full browse list. Use resolve_news_source when the user names one specific site and you need its canonical sourceId.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(searchNewsSourcesInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(searchNewsSourcesOutputSchema)),
});
export type SearchNewsSourcesInput = typeof searchNewsSourcesInputSchema.Type;
export type SearchNewsSourcesOutput = typeof searchNewsSourcesOutputSchema.Type;
