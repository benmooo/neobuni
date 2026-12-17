import { describe, expect, it } from "@effect/vitest";
import { createKnowledgeChunk, createKnowledgeDocument, listEvents } from "@neobuni/db";
import { Effect } from "effect";

import { createToolContext, executeOf, makeProviderServiceLayer, withDatabaseRuntime } from "./test-support";

const seedKnowledge = Effect.gen(function* () {
  const document = yield* createKnowledgeDocument({ profileId: "profile-1", title: "系统架构设计师教程（第2版）", sourceType: "pdf", trustLevel: "curated" });
  yield* createKnowledgeChunk({
    documentId: document.id,
    chunkIndex: 4,
    content: "【第2章 计算机系统基础知识 · p.36】\n片上缓存直接集成在处理器核心中。",
    keywords: ["缓存", "存储"],
    tokenCount: 120,
  });
  return document;
});

describe("knowledge tools", () => {
  it.effect("search_knowledge returns citations and logs the query", () =>
    withDatabaseRuntime(makeProviderServiceLayer(), (harness) =>
      Effect.gen(function* () {
        yield* Effect.promise(() => harness.run(seedKnowledge));
        const { createSearchKnowledgeTool } = yield* Effect.promise(() => import("./search-knowledge"));
        const execute = executeOf(createSearchKnowledgeTool(createToolContext(harness.runtime)));
        const result = yield* Effect.promise(() => execute({ query: "缓存", limit: 5 }));
        const events = yield* Effect.promise(() => harness.run(listEvents("profile-1")));
        expect(result).toMatchObject({
          count: 1,
          items: [{ chapter: "第2章 计算机系统基础知识", locator: "【第2章 计算机系统基础知识 · p.36】", page: 36, text: "片上缓存直接集成在处理器核心中。" }],
        });
        expect(events[0]).toMatchObject({ type: "tool.search_knowledge", payload: { query: "缓存", count: 1, documentTitle: null } });
      })
    )
  );

  it.effect("list_knowledge lists visible documents with chunk counts", () =>
    withDatabaseRuntime(makeProviderServiceLayer(), (harness) =>
      Effect.gen(function* () {
        yield* Effect.promise(() => harness.run(seedKnowledge));
        const { createListKnowledgeTool } = yield* Effect.promise(() => import("./list-knowledge"));
        const execute = executeOf(createListKnowledgeTool(createToolContext(harness.runtime)));
        const result = yield* Effect.promise(() => execute({ limit: 10 }));
        const events = yield* Effect.promise(() => harness.run(listEvents("profile-1")));
        expect(result).toMatchObject({ count: 1, documents: [{ chunkCount: 1, title: "系统架构设计师教程（第2版）" }] });
        expect(events[0]?.type).toBe("tool.list_knowledge");
      })
    )
  );
});
