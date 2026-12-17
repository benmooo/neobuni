import { expect, layer } from "@effect/vitest";
import { HttpStatusError, type StudyPlanNode } from "@neobuni/contracts";
import { createKnowledgeChunk, createKnowledgeDocument, upsertProviderConfig } from "@neobuni/db";
import { resetTables, seedTestProfile, testDatabaseLayer } from "@neobuni/db/testing/test-database";
import { Effect } from "effect";

import { ProviderService } from "../providers/ProviderService";
import { enrichStudyLesson } from "./enrichment-service";

const jsonResponse = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
    status: 200,
  });

const chatResponse = (content: string): Response => jsonResponse({ choices: [{ message: { content } }] });

const node: StudyPlanNode = {
  checkSpecs: [
    { answerKey: null, id: "c1", kind: "recall", prompt: "Recall", rubric: null },
    { answerKey: null, id: "c2", kind: "case", prompt: "Apply", rubric: null },
    { answerKey: null, id: "c3", kind: "case", prompt: "Transfer", rubric: null },
  ],
  estimatedMinutes: 40,
  howText: "画一个下单-扣库存-支付流程",
  id: "plan-1:lesson.topic.distributed-consistency.1",
  kind: "lesson",
  objective: "能解释并应用 Saga、Outbox、幂等和补偿",
  order: 1,
  paper: "case",
  parentId: "plan-1:topic.distributed-consistency",
  planId: "plan-1",
  prerequisites: [],
  resources: [],
  syllabusRefs: ["topic.distributed-consistency"],
  title: "分布式一致性实践 · 概念与框架",
  weight: 0.1,
  whatText: "分布式一致性实践：Saga、Outbox、幂等和补偿",
};

const validResponse = {
  checkSpecs: [
    {
      answerKey: "Saga uses local transactions and compensations.",
      kind: "recall",
      prompt: "Saga 与 2PC 的区别是什么？",
      rubric: "答出本地事务与补偿",
    },
    {
      answerKey: null,
      kind: "case",
      prompt: "支付超时后如何补偿？",
      rubric: "答出补偿顺序与幂等",
    },
    {
      answerKey: null,
      kind: "case",
      prompt: "加入优惠券服务后如何调整？",
      rubric: "答出新增补偿步骤",
    },
  ],
  howText: "10 分钟读 Saga；15 分钟画三条分支；10 分钟做真题；5 分钟复述。",
  objective: "能画出下单链路的 Saga 并说明补偿失败兜底。",
  resources: ["教材：分布式事务"],
  whatText: "Saga 编排方式；补偿配对；幂等键。",
};

const reset = () =>
  resetTables(
    "study_checks",
    "study_mastery",
    "study_sessions",
    "study_plan_nodes",
    "study_plans",
    "study_goal_configs",
    "goals",
    "events",
    "knowledge_chunks",
    "knowledge_documents",
    "provider_configs",
    "profiles",
    "`user`"
  );

const seedProvider = (enabled = true) =>
  Effect.gen(function* () {
    yield* reset();
    yield* seedTestProfile();
    if (enabled) {
      yield* upsertProviderConfig("profile-1", "memory_reasoning", {
        apiKey: "test-key",
        baseUrl: "https://example.com/v1",
        enabled: true,
        metadata: {},
        model: "test-model",
        protocol: "openai",
        provider: "openai",
      });
    }
  });

const seedExcerpts = (pages: number[]) =>
  Effect.gen(function* () {
    const document = yield* createKnowledgeDocument({
      profileId: "profile-1",
      scope: "profile",
      sourceType: "textbook",
      title: "系统架构设计师教程",
      trustLevel: "system",
    });
    yield* Effect.forEach(
      pages,
      (page, index) =>
        createKnowledgeChunk({
          chunkIndex: index,
          content: `【第12章 系统架构设计基础知识 · p.${page}-${page + 1}】\n分布式一致性实践：管道-过滤器把处理步骤做成过滤器，Saga 用补偿保证最终一致。`,
          documentId: document.id,
          keywords: ["分布式一致性", "Saga"],
          tokenCount: 80,
        }),
      { concurrency: 1, discard: true }
    );
  });

const runEnrich = (request: Parameters<typeof ProviderService.layerTest>[0]["request"]) =>
  enrichStudyLesson({
    desiredOutcome: "Pass the exam",
    goalTitle: "系统架构设计师",
    node,
    profileId: "profile-1",
  }).pipe(Effect.provide(ProviderService.layerTest({ request })));

layer(testDatabaseLayer("study-enrichment"))("enrichStudyLesson", (it) => {
  it.effect("returns validated enriched content with stable check ids", () =>
    Effect.gen(function* () {
      yield* seedProvider();
      const result = yield* runEnrich(() => Effect.succeed(chatResponse(JSON.stringify(validResponse))));
      if (result.status !== "ok") {
        throw new Error(`expected ok, received ${result.status}`);
      }
      expect(result.enrichment).toMatchObject({
        howText: validResponse.howText,
        objective: validResponse.objective,
        source: "llm",
        whatText: validResponse.whatText,
      });
      expect(result.enrichment.checkSpecs).toHaveLength(3);
      expect(result.enrichment.checkSpecs[0]).toMatchObject({
        id: `${node.id}.enriched.1`,
        kind: "recall",
      });
      expect(result.enrichment.checkSpecs[1]?.id).toBe(`${node.id}.enriched.2`);
    })
  );

  it.effect("reports missing_provider when no reasoning provider is configured", () =>
    Effect.gen(function* () {
      yield* seedProvider(false);
      const result = yield* runEnrich(() => Effect.die("provider should not be called"));
      expect(result).toEqual({ status: "missing_provider" });
    })
  );

  it.effect("reports provider_error when the model returns invalid JSON", () =>
    Effect.gen(function* () {
      yield* seedProvider();
      const result = yield* runEnrich(() => Effect.succeed(chatResponse("not json")));
      expect(result.status).toBe("provider_error");
    })
  );

  it.effect("surfaces the provider failure message instead of hiding it", () =>
    Effect.gen(function* () {
      yield* seedProvider();
      const result = yield* runEnrich(() =>
        Effect.fail(
          new HttpStatusError({
            message: "OpenAI-compatible request failed (402): Insufficient account funds",
            operation: "createChatCompletion",
            retryable: false,
            status: 402,
          })
        )
      );
      expect(result).toEqual({
        message: "OpenAI-compatible request failed (402): Insufficient account funds",
        status: "provider_error",
      });
    })
  );

  it.effect("attaches textbook material when excerpts are available", () =>
    Effect.gen(function* () {
      yield* seedProvider();
      yield* seedExcerpts([270, 273]);
      const result = yield* runEnrich((_input, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          messages: Array<{ content: string }>;
        };
        const isMaterial = String(body.messages[0]?.content ?? "").includes("教材编写者");
        return Effect.succeed(
          chatResponse(
            isMaterial
              ? JSON.stringify({
                  sections: [
                    {
                      body: "Saga 用本地事务与补偿（见 第12章 p.270）。",
                      heading: "概念讲解",
                    },
                  ],
                })
              : JSON.stringify(validResponse)
          )
        );
      });
      if (result.status !== "ok") {
        throw new Error(`expected ok, received ${result.status}`);
      }
      expect(result.enrichment.checkSpecs).toHaveLength(3);
      expect(result.materialStatus).toBe("ok");
      expect(result.enrichment.material).toMatchObject({
        sections: [
          {
            body: "Saga 用本地事务与补偿（见 第12章 p.270）。",
            heading: "概念讲解",
          },
        ],
      });
      expect(result.enrichment.material?.excerpts.map((excerpt) => excerpt.page).sort((left, right) => left - right)).toEqual([270, 273]);
      const excerpt270 = result.enrichment.material?.excerpts.find((excerpt) => excerpt.page === 270);
      expect(excerpt270).toMatchObject({
        chapter: "第12章 系统架构设计基础知识",
        locator: "【第12章 系统架构设计基础知识 · p.270-271】",
        page: 270,
        pageEnd: 271,
      });
    })
  );

  it.effect("keeps the summary when the material call returns non-JSON", () =>
    Effect.gen(function* () {
      yield* seedProvider();
      yield* seedExcerpts([270]);
      const result = yield* runEnrich((_input, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          messages: Array<{ content: string }>;
        };
        const isMaterial = String(body.messages[0]?.content ?? "").includes("教材编写者");
        return Effect.succeed(chatResponse(isMaterial ? "这不是 JSON" : JSON.stringify(validResponse)));
      });
      if (result.status !== "ok") {
        throw new Error(`expected ok, received ${result.status}`);
      }
      expect(result.enrichment.whatText).toBe(validResponse.whatText);
      expect(result.enrichment.material ?? null).toBeNull();
      expect(result.materialStatus).toBe("failed");
    })
  );

  it.effect("reports no_sources when retrieval returns nothing", () =>
    Effect.gen(function* () {
      yield* seedProvider();
      const result = yield* runEnrich(() => Effect.succeed(chatResponse(JSON.stringify(validResponse))));
      if (result.status !== "ok") {
        throw new Error(`expected ok, received ${result.status}`);
      }
      expect(result.enrichment.material ?? null).toBeNull();
      expect(result.materialStatus).toBe("no_sources");
    })
  );

  it.effect("passes the lesson and goal to the provider", () =>
    Effect.gen(function* () {
      yield* seedProvider();
      let userContent = "";
      yield* runEnrich((_input, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          messages: Array<{ content: string }>;
        };
        userContent = body.messages[1]?.content ?? "";
        return Effect.succeed(chatResponse(JSON.stringify(validResponse)));
      });
      expect(userContent).toContain(node.title);
      expect(userContent).toContain("系统架构设计师");
    })
  );
});
