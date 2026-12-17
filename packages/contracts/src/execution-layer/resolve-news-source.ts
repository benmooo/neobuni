import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";
import * as news from "./news-shared";

export const newsSourceMatchKindSchema = Schema.Literals(["source_id", "name", "label", "alias", "description"]);
export const newsSourceResolutionStatusSchema = Schema.Literals(["resolved", "ambiguous", "not_found"]);
export const resolvedNewsSourceCandidateSchema = Schema.Struct({
  source: news.newsSourceSchema,
  matchKind: newsSourceMatchKindSchema,
  matchedText: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  exact: Schema.Boolean,
});
export const resolveNewsSourceInputSchema = Schema.Struct({
  query: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  limit: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(10))),
});
export const resolveNewsSourceOutputSchema = Schema.Struct({
  query: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  status: newsSourceResolutionStatusSchema,
  resolvedSourceId: Schema.NullOr(news.newsSourceIdSchema),
  resolution: Schema.NullOr(resolvedNewsSourceCandidateSchema),
  count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  items: Schema.Array(resolvedNewsSourceCandidateSchema),
});
export const resolveNewsSourceDef = toolDefinition({
  name: "resolve_news_source",
  description:
    "Resolve a user-provided news site name, label, or alias to one canonical curated sourceId. Use this before get_news_headlines when the user names a site naturally, such as '少数派', 'Hacker News', or 'GitHub Trending'. If the user already provides the canonical sourceId such as 'sspai', call get_news_headlines directly.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(resolveNewsSourceInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(resolveNewsSourceOutputSchema)),
});
export type NewsSourceMatchKind = typeof newsSourceMatchKindSchema.Type;
export type NewsSourceResolutionStatus = typeof newsSourceResolutionStatusSchema.Type;
export type ResolvedNewsSourceCandidate = typeof resolvedNewsSourceCandidateSchema.Type;
export type ResolveNewsSourceInput = typeof resolveNewsSourceInputSchema.Type;
export type ResolveNewsSourceOutput = typeof resolveNewsSourceOutputSchema.Type;
