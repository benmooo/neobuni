import { describe, expect, layer, test } from "@effect/vitest";
import { createKnowledgeChunk, createKnowledgeDocument } from "@neobuni/db";
import { resetTables, seedTestProfile, testDatabaseLayer } from "@neobuni/db/testing/test-database";
import { Effect } from "effect";

import { parseChunkLocator } from "../memory/knowledge-locator";
import { ProviderService } from "../providers/ProviderService";
import { retrieveTextbookExcerpts, toMaterialExcerpts } from "./textbook-retrieval";

describe("parseChunkLocator", () => {
  test("reads chapter, page and page range from a chunk header", () => {
    expect(parseChunkLocator("【第13章 层次式架构设计理论与实践 · p.459-461】\n分层式体系结构…")).toEqual({
      chapter: "第13章 层次式架构设计理论与实践",
      locator: "【第13章 层次式架构设计理论与实践 · p.459-461】",
      page: 459,
      pageEnd: 461,
    });
  });

  test("keeps single-page chunks without a range", () => {
    expect(parseChunkLocator("【第9章 软件可靠性基础知识 · p.334】\n软件可靠性…")).toMatchObject({ page: 334, pageEnd: null });
  });

  test("ignores chunks without a locator or body", () => {
    expect(parseChunkLocator("普通文本，没有位置标记")).toBeNull();
    expect(parseChunkLocator("【第1章 绪论 · p.13】")).toBeNull();
    expect(parseChunkLocator("【第1章 绪论 · p.abc】\n正文")).toBeNull();
  });

  test("normalises an inverted page range", () => {
    expect(parseChunkLocator("【第2章 计算机系统基础知识 · p.40-38】\n正文")).toMatchObject({ page: 40, pageEnd: null });
  });
});

layer(testDatabaseLayer("textbook-retrieval"))("retrieveTextbookExcerpts", (it) => {
  const seed = () =>
    Effect.gen(function* () {
      yield* resetTables("knowledge_chunks", "knowledge_documents", "provider_configs", "profiles", "`user`");
      yield* seedTestProfile();
      const document = yield* createKnowledgeDocument({
        profileId: "profile-1",
        scope: "profile",
        sourceType: "textbook",
        title: "系统架构设计师教程",
        trustLevel: "system",
      });
      const chunks = [
        {
          content:
            "【第12章 系统架构设计基础知识 · p.270-271】\n分布式一致性实践需要拆分边界并解释补偿机制，这一段正文足够长用于摘录测试并且包含足够的上下文信息。",
          page: 270,
        },
        {
          content: "【第12章 系统架构设计基础知识 · p.270】\n分布式一致性实践的重复页面正文足够长，应该被同一页码去重逻辑跳过，并包含足够的上下文信息。",
          page: 270,
        },
        {
          content: "【第12章 系统架构设计基础知识 · p.273】\n分布式一致性实践中的幂等键和重试策略正文足够长用于第二个摘录，并包含足够的上下文信息。",
          page: 273,
        },
        {
          content: "【第13章 层次式架构设计理论与实践 · p.459-461】\n分布式一致性实践的其他章节内容应该因章节过滤而不被返回，并包含足够的上下文信息。",
          page: 459,
        },
      ];
      yield* Effect.forEach(
        chunks,
        (chunk, index) =>
          createKnowledgeChunk({
            chunkIndex: index,
            content: chunk.content,
            documentId: document.id,
            keywords: ["分布式一致性"],
            tokenCount: 80,
          }),
        { concurrency: 1, discard: true }
      );
    });

  const retrieve = (input: { limit?: number }) =>
    retrieveTextbookExcerpts({
      ...input,
      profileId: "profile-1",
      query: "分布式一致性 实践",
      topicIds: ["topic.distributed-consistency"],
    }).pipe(
      Effect.provide(
        ProviderService.layerTest({
          request: () => Effect.die("embedding provider should not be called"),
        })
      )
    );

  it.effect("filters by chapter, dedupes pages, and maps material excerpts", () =>
    Effect.gen(function* () {
      yield* seed();
      const excerpts = yield* retrieve({});
      expect(excerpts.map((excerpt) => excerpt.page).sort((a, b) => a - b)).toEqual([270, 273]);
      const byPage = new Map(excerpts.map((excerpt) => [excerpt.page, excerpt]));
      const excerpt270 = byPage.get(270);
      expect(excerpt270).toMatchObject({
        chapter: "第12章 系统架构设计基础知识",
        page: 270,
      });
      expect(["【第12章 系统架构设计基础知识 · p.270-271】", "【第12章 系统架构设计基础知识 · p.270】"].includes(excerpt270?.locator ?? "")).toBe(true);
      const material = toMaterialExcerpts(excerpts);
      expect(material).toHaveLength(2);
      expect(material.find((excerpt) => excerpt.page === 270)).toEqual({
        chapter: "第12章 系统架构设计基础知识",
        locator: excerpt270?.locator,
        page: 270,
        pageEnd: excerpt270?.pageEnd ?? null,
        text: excerpt270?.text,
      });
      expect(material.find((excerpt) => excerpt.page === 273)).toEqual({
        chapter: "第12章 系统架构设计基础知识",
        locator: "【第12章 系统架构设计基础知识 · p.273】",
        page: 273,
        pageEnd: null,
        text: byPage.get(273)?.text,
      });
      expect(material[0]).not.toHaveProperty("chunkId");
    })
  );

  it.effect("respects the excerpt limit", () =>
    Effect.gen(function* () {
      yield* seed();
      const excerpts = yield* retrieve({ limit: 1 });
      expect(excerpts).toHaveLength(1);
      expect([270, 273]).toContain(excerpts[0]?.page);
    })
  );

  it.effect("returns nothing when no chunks match", () =>
    Effect.gen(function* () {
      yield* resetTables("knowledge_chunks", "knowledge_documents", "provider_configs", "profiles", "`user`");
      yield* seedTestProfile();
      const excerpts = yield* retrieve({});
      expect(excerpts).toEqual([]);
    })
  );
});
