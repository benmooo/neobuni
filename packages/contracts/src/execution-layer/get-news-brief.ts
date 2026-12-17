import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";
import { isoDateTimeSchema } from "../platform/common/base";
import * as news from "./news-shared";

export const getNewsBriefInputSchema = Schema.Struct({
  briefId: news.newsBriefIdSchema,
  countPerSource: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(10))),
  maxItems: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(30))),
});
export const getNewsBriefOutputSchema = Schema.Struct({
  provider: news.newsProviderSchema,
  briefId: news.newsBriefIdSchema,
  briefLabel: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  updatedTime: Schema.NullOr(isoDateTimeSchema),
  count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  sourceCount: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  items: Schema.Array(news.newsHeadlineSchema),
  sources: Schema.Array(news.newsSourceFetchResultSchema),
  notes: Schema.Array(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(500))),
});
export const getNewsBriefDef = toolDefinition({
  name: "get_news_brief",
  description:
    "Fetch a curated multi-source news brief from NewsNow, such as the AI mix, broad tech mix, or China/community mix. Use this when the user asks for a default news bundle instead of one concrete source.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(getNewsBriefInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(getNewsBriefOutputSchema)),
});
export type GetNewsBriefInput = typeof getNewsBriefInputSchema.Type;
export type GetNewsBriefOutput = typeof getNewsBriefOutputSchema.Type;
