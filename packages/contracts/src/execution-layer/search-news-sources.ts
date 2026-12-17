import * as news from "./news-shared";
import * as k from "./schema-kit";
export const searchNewsSourcesInputSchema = k.refined(
  {
    query: k.opt(k.t(120)),
    category: k.opt(news.newsSourceCategorySchema),
    enabledOnly: k.opt(k.bool),
    limit: k.opt(k.int(1, 100)),
  },
  (input) => input.query !== undefined || input.category !== undefined,
  "search_news_sources requires query or category."
);
export const searchNewsSourcesOutputSchema = k.struct({
  count: k.int(0),
  items: k.list(news.newsSourceSchema),
});
export const searchNewsSourcesDef = k.tool({
  name: "search_news_sources",
  description:
    "Search or filter curated NewsNow sources by query text and/or category when the user wants a narrowed browse list, such as finance feeds or domestic news sources. Use list_news_sources for the full browse list. Use resolve_news_source when the user names one specific site and you need its canonical sourceId.",
  inputSchema: searchNewsSourcesInputSchema,
  outputSchema: searchNewsSourcesOutputSchema,
});
export type SearchNewsSourcesInput = k.Infer<typeof searchNewsSourcesInputSchema>;
export type SearchNewsSourcesOutput = k.Infer<typeof searchNewsSourcesOutputSchema>;
