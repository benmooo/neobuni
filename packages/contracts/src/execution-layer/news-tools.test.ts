import { describe, expect, test } from "@effect/vitest";
import { Result, Schema } from "effect";
import { getNewsHeadlinesInputSchema } from "./get-news-headlines";

const parse = Schema.decodeUnknownSync;
const fails = (schema: Parameters<typeof Schema.decodeUnknownResult>[0], value: unknown) => Result.isFailure(Schema.decodeUnknownResult(schema)(value));
describe("news execution-layer contracts", () => {
  test("getNewsHeadlinesInputSchema accepts curated source ids and rejects unknown ids", () => {
    expect(parse(getNewsHeadlinesInputSchema)({ sourceId: "cls-telegraph" }).sourceId).toBe("cls-telegraph");
    expect(fails(getNewsHeadlinesInputSchema, { sourceId: "unknown-source" })).toBe(true);
  });
  test("tools export resolve_news_source contract", async () => {
    const mod = await import("./tools");
    expect("resolveNewsSourceDef" in mod).toBe(true);
    expect("resolveNewsSourceInputSchema" in mod).toBe(true);
    if (!("resolveNewsSourceDef" in mod && "resolveNewsSourceInputSchema" in mod)) {
      return;
    }
    expect(parse(mod.resolveNewsSourceInputSchema)({ query: "少数派" }).query).toBe("少数派");
  });
  test("tools do not export deprecated open_settings contract", async () => {
    const mod = await import("./tools");
    expect("openSettingsDef" in mod).toBe(false);
    expect("openSettingsInputSchema" in mod).toBe(false);
  });
  test("tools do not export the deprecated GitHub Trending contract", async () => {
    const mod = await import("./tools");
    expect("getGithubTrendingReposDef" in mod).toBe(false);
    expect("getGithubTrendingReposInputSchema" in mod).toBe(false);
  });
});
