import * as k from "./schema-kit";
export const webProviderSchema = k.one("deepseek");
export const webSummaryLengthSchema = k.csv("short,medium,long");
export const webSearchResultItemSchema = k.struct({
  rank: k.int(1),
  title: k.t(),
  url: k.url,
  snippet: k.nul(k.t()),
  sourceName: k.nul(k.t()),
  publishedAt: k.nul(k.iso),
});
export const webPageDocumentSchema = k.struct({
  url: k.url,
  finalUrl: k.url,
  title: k.nul(k.t()),
  siteName: k.nul(k.t()),
  byline: k.nul(k.t()),
  publishedAt: k.nul(k.iso),
  language: k.nul(k.t()),
  excerpt: k.nul(k.t()),
  markdown: k.str,
  plainText: k.str,
  statusCode: k.nul(k.int(1)),
  extractionMethod: k.csv("reader,rendered,provider"),
  warnings: k.list(k.str),
  fetchedAt: k.iso,
});
export type WebPageDocument = k.Infer<typeof webPageDocumentSchema>;
export type WebSearchResultItem = k.Infer<typeof webSearchResultItemSchema>;
