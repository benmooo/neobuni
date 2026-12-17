import { Schema } from "effect";
import { isoDateTimeSchema } from "../platform/common/base";

export const newsProviderSchema = Schema.Literal("newsnow");
export const newsSourceIdValues = [
  "v2ex-share",
  "coolapk",
  "36kr-quick",
  "36kr-renqi",
  "ithome",
  "pcbeta-windows11",
  "solidot",
  "hackernews",
  "producthunt",
  "github-trending-today",
  "sspai",
  "juejin",
  "baidu",
  "nowcoder",
  "ifeng",
  "chongbuluo-latest",
  "chongbuluo-hot",
  "zhihu",
  "weibo",
  "douyin",
  "hupu",
  "tieba",
  "toutiao",
  "thepaper",
  "bilibili-hot-search",
  "freebuf",
  "qqvideo-tv-hotsearch",
  "douban",
  "tencent-hot",
  "iqiyi-hot-ranklist",
  "zaobao",
  "sputniknewscn",
  "cankaoxiaoxi",
  "kaopu",
  "steam",
  "cls-depth",
  "cls-hot",
  "cls-telegraph",
  "mktnews-flash",
  "wallstreetcn-quick",
  "wallstreetcn-news",
  "wallstreetcn-hot",
  "xueqiu-hotstock",
  "gelonghui",
  "fastbull-express",
  "fastbull-news",
  "jin10",
] as const;
export const newsSourceIdSchema = Schema.Literals(newsSourceIdValues);
export const newsSourceCategorySchema = Schema.Literals(["technology", "domestic", "international", "finance"]);
export const newsBriefIdSchema = Schema.Literals(["ai", "tech", "china"]);
export const newsSourceSchema = Schema.Struct({
  provider: newsProviderSchema,
  sourceId: newsSourceIdSchema,
  name: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  label: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  subtitle: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120))),
  description: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(400))),
  category: newsSourceCategorySchema,
  locale: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(40)),
  enabled: Schema.Boolean,
});
export const newsHeadlineSchema = Schema.Struct({
  rank: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  sourceId: newsSourceIdSchema,
  sourceName: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  title: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(500)),
  url: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(2000)),
  mobileUrl: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(2000))),
  publishedAt: Schema.NullOr(isoDateTimeSchema),
});
export const newsBriefSchema = Schema.Struct({
  briefId: newsBriefIdSchema,
  label: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  description: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(400)),
  sourceIds: Schema.Array(newsSourceIdSchema).check(Schema.isMinLength(1), Schema.isMaxLength(12)),
});
export const newsSourceFetchStatusSchema = Schema.Literals(["ok", "error"]);
export const newsSourceFetchResultSchema = Schema.Struct({
  sourceId: newsSourceIdSchema,
  sourceName: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  status: newsSourceFetchStatusSchema,
  updatedTime: Schema.NullOr(isoDateTimeSchema),
  itemCount: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  error: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(500))),
});
export type NewsBrief = typeof newsBriefSchema.Type;
export type NewsBriefId = typeof newsBriefIdSchema.Type;
export type NewsHeadline = typeof newsHeadlineSchema.Type;
export type NewsProvider = typeof newsProviderSchema.Type;
export type NewsSource = typeof newsSourceSchema.Type;
export type NewsSourceCategory = typeof newsSourceCategorySchema.Type;
export type NewsSourceId = typeof newsSourceIdSchema.Type;
export type NewsSourceFetchResult = typeof newsSourceFetchResultSchema.Type;
