import { Schema } from "effect";
import { isoDateTimeSchema, urlSchema } from "../platform/common/base";

export const webProviderSchema = Schema.Literal("deepseek");
export const webSummaryLengthSchema = Schema.Literals(["short", "medium", "long"]);
export const webSearchResultItemSchema = Schema.Struct({
  rank: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  title: Schema.Trim.check(Schema.isMinLength(1)),
  url: urlSchema,
  snippet: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
  sourceName: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
  publishedAt: Schema.NullOr(isoDateTimeSchema),
});
export const webPageDocumentSchema = Schema.Struct({
  url: urlSchema,
  finalUrl: urlSchema,
  title: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
  siteName: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
  byline: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
  publishedAt: Schema.NullOr(isoDateTimeSchema),
  language: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
  excerpt: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
  markdown: Schema.String,
  plainText: Schema.String,
  statusCode: Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))),
  extractionMethod: Schema.Literals(["reader", "rendered", "provider"]),
  warnings: Schema.Array(Schema.String),
  fetchedAt: isoDateTimeSchema,
});
export type WebPageDocument = typeof webPageDocumentSchema.Type;
export type WebSearchResultItem = typeof webSearchResultItemSchema.Type;
