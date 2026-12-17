import { toolDefinition } from "@tanstack/ai";
import { Schema, SchemaGetter } from "effect";
import * as news from "./news-shared";

export const listNewsSourcesInputSchema = Schema.StructWithRest(Schema.Struct({}), [Schema.Record(Schema.String, Schema.Unknown)]).pipe(
  Schema.decodeTo(Schema.Struct({}), { decode: SchemaGetter.transform(() => ({})), encode: SchemaGetter.transform(() => ({})) })
);
export const listNewsSourcesOutputSchema = Schema.Struct({
  count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  items: Schema.Array(news.newsSourceSchema),
});
export const listNewsSourcesDef = toolDefinition({
  name: "list_news_sources",
  description:
    "List every curated NewsNow source that Buni can query. Use this when the user asks what news feeds are available or wants the full browse list. Do not pass filters here; use search_news_sources when the user asks for a narrowed subset, and use resolve_news_source when the user names one concrete site but not its canonical sourceId.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(listNewsSourcesInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(listNewsSourcesOutputSchema)),
});
export type ListNewsSourcesInput = typeof listNewsSourcesInputSchema.Type;
export type ListNewsSourcesOutput = typeof listNewsSourcesOutputSchema.Type;
