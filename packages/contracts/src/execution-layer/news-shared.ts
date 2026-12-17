import * as k from "./schema-kit";
export const newsProviderSchema = k.one("newsnow");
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
export const newsSourceIdSchema = k.enums(newsSourceIdValues);
export const newsSourceCategorySchema = k.csv("technology,domestic,international,finance");
export const newsBriefIdSchema = k.csv("ai,tech,china");
export const newsSourceSchema = k.struct({
  provider: newsProviderSchema,
  sourceId: newsSourceIdSchema,
  name: k.t(120),
  label: k.t(120),
  subtitle: k.nul(k.t(120)),
  description: k.nul(k.t(400)),
  category: newsSourceCategorySchema,
  locale: k.t(40),
  enabled: k.bool,
});
export const newsHeadlineSchema = k.struct({
  rank: k.int(1),
  sourceId: newsSourceIdSchema,
  sourceName: k.t(120),
  title: k.t(500),
  url: k.t(2000),
  mobileUrl: k.nul(k.t(2000)),
  publishedAt: k.nul(k.iso),
});
export const newsBriefSchema = k.struct({
  briefId: newsBriefIdSchema,
  label: k.t(120),
  description: k.t(400),
  sourceIds: k.list(newsSourceIdSchema, { min: 1, max: 12 }),
});
export const newsSourceFetchStatusSchema = k.csv("ok,error");
export const newsSourceFetchResultSchema = k.struct({
  sourceId: newsSourceIdSchema,
  sourceName: k.t(120),
  status: newsSourceFetchStatusSchema,
  updatedTime: k.nul(k.iso),
  itemCount: k.int(0),
  error: k.nul(k.t(500)),
});
export type NewsBrief = k.Infer<typeof newsBriefSchema>;
export type NewsBriefId = k.Infer<typeof newsBriefIdSchema>;
export type NewsHeadline = k.Infer<typeof newsHeadlineSchema>;
export type NewsProvider = k.Infer<typeof newsProviderSchema>;
export type NewsSource = k.Infer<typeof newsSourceSchema>;
export type NewsSourceCategory = k.Infer<typeof newsSourceCategorySchema>;
export type NewsSourceId = k.Infer<typeof newsSourceIdSchema>;
export type NewsSourceFetchResult = k.Infer<typeof newsSourceFetchResultSchema>;
