import * as news from "./news-shared";
import * as k from "./schema-kit";
export const newsSourceMatchKindSchema = k.csv("source_id,name,label,alias,description");
export const newsSourceResolutionStatusSchema = k.csv("resolved,ambiguous,not_found");
export const resolvedNewsSourceCandidateSchema = k.struct({
  source: news.newsSourceSchema,
  matchKind: newsSourceMatchKindSchema,
  matchedText: k.t(200),
  exact: k.bool,
});
export const resolveNewsSourceInputSchema = k.struct({
  query: k.t(120),
  limit: k.opt(k.int(1, 10)),
});
export const resolveNewsSourceOutputSchema = k.struct({
  query: k.t(120),
  status: newsSourceResolutionStatusSchema,
  resolvedSourceId: k.nul(news.newsSourceIdSchema),
  resolution: k.nul(resolvedNewsSourceCandidateSchema),
  count: k.int(0),
  items: k.list(resolvedNewsSourceCandidateSchema),
});
export const resolveNewsSourceDef = k.tool({
  name: "resolve_news_source",
  description:
    "Resolve a user-provided news site name, label, or alias to one canonical curated sourceId. Use this before get_news_headlines when the user names a site naturally, such as '少数派', 'Hacker News', or 'GitHub Trending'. If the user already provides the canonical sourceId such as 'sspai', call get_news_headlines directly.",
  inputSchema: resolveNewsSourceInputSchema,
  outputSchema: resolveNewsSourceOutputSchema,
});
export type NewsSourceMatchKind = k.Infer<typeof newsSourceMatchKindSchema>;
export type NewsSourceResolutionStatus = k.Infer<typeof newsSourceResolutionStatusSchema>;
export type ResolvedNewsSourceCandidate = k.Infer<typeof resolvedNewsSourceCandidateSchema>;
export type ResolveNewsSourceInput = k.Infer<typeof resolveNewsSourceInputSchema>;
export type ResolveNewsSourceOutput = k.Infer<typeof resolveNewsSourceOutputSchema>;
