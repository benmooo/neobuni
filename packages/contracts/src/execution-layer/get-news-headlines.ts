import * as news from "./news-shared";
import * as k from "./schema-kit";
export const getNewsHeadlinesInputSchema = k.struct({
  sourceId: news.newsSourceIdSchema,
  count: k.opt(k.int(1, 20)),
});
export const getNewsHeadlinesOutputSchema = k.struct({
  provider: news.newsProviderSchema,
  sourceId: news.newsSourceIdSchema,
  sourceName: k.t(120),
  updatedTime: k.nul(k.iso),
  count: k.int(0),
  items: k.list(news.newsHeadlineSchema),
});
export const getNewsHeadlinesDef = k.tool({
  name: "get_news_headlines",
  description:
    "Fetch the latest hot headlines from one concrete NewsNow source. Use this when the user already provides the canonical sourceId, such as 'sspai' or 'hackernews', or after resolve_news_source has resolved a named site to a canonical sourceId.",
  inputSchema: getNewsHeadlinesInputSchema,
  outputSchema: getNewsHeadlinesOutputSchema,
});
export type GetNewsHeadlinesInput = k.Infer<typeof getNewsHeadlinesInputSchema>;
export type GetNewsHeadlinesOutput = k.Infer<typeof getNewsHeadlinesOutputSchema>;
