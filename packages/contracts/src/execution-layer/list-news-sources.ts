import * as news from "./news-shared";
import * as k from "./schema-kit";
export const listNewsSourcesInputSchema = k.std(
  k.transform(
    k.passthrough({}),
    k.Schema.Struct({}),
    () => ({}),
    () => ({})
  )
);
export const listNewsSourcesOutputSchema = k.struct({
  count: k.int(0),
  items: k.list(news.newsSourceSchema),
});
export const listNewsSourcesDef = k.tool({
  name: "list_news_sources",
  description:
    "List every curated NewsNow source that Buni can query. Use this when the user asks what news feeds are available or wants the full browse list. Do not pass filters here; use search_news_sources when the user asks for a narrowed subset, and use resolve_news_source when the user names one concrete site but not its canonical sourceId.",
  inputSchema: listNewsSourcesInputSchema,
  outputSchema: listNewsSourcesOutputSchema,
});
export type ListNewsSourcesInput = k.Infer<typeof listNewsSourcesInputSchema>;
export type ListNewsSourcesOutput = k.Infer<typeof listNewsSourcesOutputSchema>;
