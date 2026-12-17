import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";

import { getNewsBriefById, getNewsSourceById, listAllNewsSources, resolveNewsSourceQuery, searchNewsSources } from "./newsnow-catalog";

describe("newsnow catalog", () => {
  it.effect("lists the full enabled source catalog in the requested order", () =>
    Effect.sync(() => {
      expect(listAllNewsSources().map((item) => item.sourceId)).toEqual([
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
      ]);
    })
  );

  it.effect("maps every source to one of the four catalog groups", () =>
    Effect.sync(() => {
      const counts: Record<string, number> = {};
      for (const source of listAllNewsSources()) {
        counts[source.category] = (counts[source.category] ?? 0) + 1;
      }
      expect(counts).toEqual({
        technology: 12,
        domestic: 18,
        international: 5,
        finance: 12,
      });
    })
  );

  it.effect("preserves publisher variants as structured subtitles", () =>
    Effect.sync(() => {
      expect(getNewsSourceById("36kr-quick")).toMatchObject({
        label: "36氪",
        subtitle: "快讯",
        category: "technology",
        locale: "zh-CN",
        enabled: true,
      });
      expect(getNewsSourceById("cls-telegraph")).toMatchObject({
        label: "财联社",
        subtitle: "电报",
        category: "finance",
        locale: "zh-CN",
        enabled: true,
      });
    })
  );

  it.effect("supports searching source labels, aliases, and catalog groups", () =>
    Effect.sync(() => {
      expect(searchNewsSources({ query: "bilibili" }).map((item) => item.sourceId)).toEqual(["bilibili-hot-search"]);
      expect(searchNewsSources({ query: "少数派" }).map((item) => item.sourceId)).toEqual(["sspai"]);
      expect(searchNewsSources({ query: "IT之家" }).map((item) => item.sourceId)).toEqual(["ithome"]);
      expect(searchNewsSources({ category: "international" }).map((item) => item.sourceId)).toEqual([
        "zaobao",
        "sputniknewscn",
        "cankaoxiaoxi",
        "kaopu",
        "steam",
      ]);
    })
  );

  it.effect("resolves qualified variants and marks publisher-only names ambiguous", () =>
    Effect.sync(() => {
      const resolved = resolveNewsSourceQuery({ query: "36氪 快讯" });
      const ambiguous = resolveNewsSourceQuery({ query: "财联社" });
      const exact = resolveNewsSourceQuery({ query: "少数派" });
      expect(resolved.status).toBe("resolved");
      expect(resolved.resolvedSourceId).toBe("36kr-quick");
      expect(resolved.resolution?.matchKind).toBe("alias");
      expect(ambiguous.status).toBe("ambiguous");
      expect(ambiguous.resolvedSourceId).toBeNull();
      expect(ambiguous.items.map((item) => item.source.sourceId)).toEqual(["cls-depth", "cls-hot", "cls-telegraph"]);
      expect(exact.status).toBe("resolved");
      expect(exact.resolvedSourceId).toBe("sspai");
    })
  );

  it.effect("does not resolve ambiguous publishers when candidates are limited", () =>
    Effect.sync(() => {
      const result = resolveNewsSourceQuery({ query: "财联社", limit: 1 });
      expect(result.status).toBe("ambiguous");
      expect(result.resolvedSourceId).toBeNull();
      expect(result.count).toBe(3);
      expect(result.items.map((item) => item.source.sourceId)).toEqual(["cls-depth"]);
    })
  );

  it.effect("updates curated briefs to canonical source ids", () =>
    Effect.sync(() => {
      expect(getNewsBriefById("tech")?.sourceIds).toEqual(["hackernews", "github-trending-today", "producthunt", "36kr-quick", "ithome", "juejin", "sspai"]);
      expect(getNewsBriefById("china")?.sourceIds).toEqual(["v2ex-share", "zhihu", "weibo", "bilibili-hot-search", "sspai", "thepaper"]);
    })
  );
});
