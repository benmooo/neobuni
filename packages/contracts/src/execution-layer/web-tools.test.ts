import { describe, expect, test } from "@effect/vitest";
import { Result, Schema } from "effect";

const parse = Schema.decodeUnknownSync;
const fails = (schema: Parameters<typeof Schema.decodeUnknownResult>[0], value: unknown) => Result.isFailure(Schema.decodeUnknownResult(schema)(value));
describe("web execution-layer contracts", () => {
  test("fetch-page contract accepts https URLs", async () => {
    const mod = await import("./fetch-page");
    if (!("fetchPageInputSchema" in mod)) {
      throw new Error("Expected fetchPageInputSchema export.");
    }
    expect(parse(mod.fetchPageInputSchema)({ url: "https://example.com/post" }).url).toBe("https://example.com/post");
  });
  test("extract-page contract requires an instruction", async () => {
    const mod = await import("./extract-page");
    if (!("extractPageInputSchema" in mod)) {
      throw new Error("Expected extractPageInputSchema export.");
    }
    expect(fails(mod.extractPageInputSchema, { url: "https://example.com/pricing" })).toBe(true);
  });
  test("save-page-to-knowledge contract accepts optional title and trust level", async () => {
    const mod = await import("./save-page-to-knowledge");
    if (!("savePageToKnowledgeInputSchema" in mod)) {
      throw new Error("Expected savePageToKnowledgeInputSchema export.");
    }
    const parsed = parse(mod.savePageToKnowledgeInputSchema)({
      url: "https://example.com/docs",
      title: "Example Docs",
      trustLevel: "curated",
    });
    expect(parsed.title).toBe("Example Docs");
    expect(parsed.trustLevel).toBe("curated");
  });
  test("search-web contract accepts query and optional domain filter", async () => {
    const mod = await import("./search-web");
    if (!("searchWebInputSchema" in mod)) {
      throw new Error("Expected searchWebInputSchema export.");
    }
    const parsed = parse(mod.searchWebInputSchema)({
      query: "buni ai agents",
      domain: "github.com",
      limit: 5,
    });
    expect(parsed.query).toBe("buni ai agents");
    expect(parsed.domain).toBe("github.com");
    expect(parsed.limit).toBe(5);
  });
  test("summarize-page contract defaults to medium length", async () => {
    const mod = await import("./summarize-page");
    if (!("summarizePageInputSchema" in mod)) {
      throw new Error("Expected summarizePageInputSchema export.");
    }
    expect(parse(mod.summarizePageInputSchema)({ url: "https://example.com/post" }).length).toBe("medium");
  });
  test("tools export all five web contracts", async () => {
    const mod = await import("./tools");
    expect("fetchPageDef" in mod).toBe(true);
    expect("extractPageDef" in mod).toBe(true);
    expect("savePageToKnowledgeDef" in mod).toBe(true);
    expect("searchWebDef" in mod).toBe(true);
    expect("summarizePageDef" in mod).toBe(true);
  });
});
