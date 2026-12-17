import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";
import { isoDateTimeSchema } from "../platform/common/base";
import * as news from "./news-shared";

export const getNewsHeadlinesInputSchema = Schema.Struct({
  sourceId: news.newsSourceIdSchema,
  count: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(20))),
});
export const getNewsHeadlinesOutputSchema = Schema.Struct({
  provider: news.newsProviderSchema,
  sourceId: news.newsSourceIdSchema,
  sourceName: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  updatedTime: Schema.NullOr(isoDateTimeSchema),
  count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  items: Schema.Array(news.newsHeadlineSchema),
});
export const getNewsHeadlinesDef = toolDefinition({
  name: "get_news_headlines",
  description:
    "Fetch the latest hot headlines from one concrete NewsNow source. Use this when the user already provides the canonical sourceId, such as 'sspai' or 'hackernews', or after resolve_news_source has resolved a named site to a canonical sourceId.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(getNewsHeadlinesInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(getNewsHeadlinesOutputSchema)),
});
export type GetNewsHeadlinesInput = typeof getNewsHeadlinesInputSchema.Type;
export type GetNewsHeadlinesOutput = typeof getNewsHeadlinesOutputSchema.Type;
