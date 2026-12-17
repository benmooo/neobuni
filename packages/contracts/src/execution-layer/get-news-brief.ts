import * as news from "./news-shared";
import * as k from "./schema-kit";
export const getNewsBriefInputSchema = k.struct({
  briefId: news.newsBriefIdSchema,
  countPerSource: k.opt(k.int(1, 10)),
  maxItems: k.opt(k.int(1, 30)),
});
export const getNewsBriefOutputSchema = k.struct({
  provider: news.newsProviderSchema,
  briefId: news.newsBriefIdSchema,
  briefLabel: k.t(120),
  updatedTime: k.nul(k.iso),
  count: k.int(0),
  sourceCount: k.int(1),
  items: k.list(news.newsHeadlineSchema),
  sources: k.list(news.newsSourceFetchResultSchema),
  notes: k.list(k.t(500)),
});
export const getNewsBriefDef = k.tool({
  name: "get_news_brief",
  description:
    "Fetch a curated multi-source news brief from NewsNow, such as the AI mix, broad tech mix, or China/community mix. Use this when the user asks for a default news bundle instead of one concrete source.",
  inputSchema: getNewsBriefInputSchema,
  outputSchema: getNewsBriefOutputSchema,
});
export type GetNewsBriefInput = k.Infer<typeof getNewsBriefInputSchema>;
export type GetNewsBriefOutput = k.Infer<typeof getNewsBriefOutputSchema>;
