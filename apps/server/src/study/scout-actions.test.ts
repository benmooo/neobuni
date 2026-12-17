import { describe, expect, layer, test } from "@effect/vitest";
import { type StudyCheckSpec, type StudyLessonEnrichment, type StudyPlanNode, studyLessonEnrichmentSchema } from "@neobuni/contracts";
import { appendEvent, createGoal, createStudyPlan, getLatestStudyPlan, listEvents, upsertProviderConfig } from "@neobuni/db";
import { resetTables, seedTestProfile, testDatabaseLayer } from "@neobuni/db/testing/test-database";
import { Effect, Result as EffectResult, Layer, Schema } from "effect";

import { HttpClient, type HttpClientShape } from "../effect/http";
import { WebSearchService } from "../integrations/web/provider";
import { ProviderService } from "../providers/ProviderService";
import type { StudyNudgeEvent } from "./nudge-service";
import { applyStudyScoutAction, parseScoutCallback, StudyPageSaver, type savePage, scoutCallbackData, toCheckSpecs } from "./scout-actions";

const DIGEST_ID = "ab12cd34";

const baseSpec = (index: number): StudyCheckSpec => ({
  answerKey: null,
  id: `base-${index}`,
  kind: "recall",
  prompt: `基础题 ${index}`,
  rubric: "要点齐全",
});

const enrichment = (): StudyLessonEnrichment => ({
  checkSpecs: [baseSpec(1), baseSpec(2), baseSpec(3)],
  enrichedAt: "2026-05-01T00:00:00.000Z",
  howText: "先读再画",
  material: null,
  objective: "掌握质量属性",
  resources: [],
  source: "llm",
  whatText: "质量属性场景",
});

const node = (overrides: Partial<StudyPlanNode> = {}): StudyPlanNode => ({
  checkSpecs: [baseSpec(1), baseSpec(2), baseSpec(3)],
  enrichment: enrichment(),
  estimatedMinutes: 40,
  howText: "先读再画",
  id: "node-1",
  kind: "lesson",
  objective: "掌握质量属性",
  order: 1,
  paper: "case",
  parentId: null,
  planId: "plan-1",
  prerequisites: [],
  resources: [],
  syllabusRefs: ["质量属性"],
  title: "质量属性场景",
  weight: 0.5,
  whatText: "质量属性场景",
  ...overrides,
});

const digestEvent = (overrides: Record<string, unknown> = {}): StudyNudgeEvent => ({
  createdAt: "2026-05-20T00:30:00.000Z",
  payload: {
    digestId: DIGEST_ID,
    goalId: "goal-1",
    items: [
      {
        host: "zhihu.com",
        kind: "article",
        title: "质量属性场景实战",
        topicKey: "node-1",
        url: "https://zhihu.com/p/1",
      },
      {
        host: "ruankao.org.cn",
        kind: "past-exam",
        topicKey: "node-1",
        url: "https://ruankao.org.cn/p/2",
      },
    ],
    localDate: "2026-05-20",
    ...overrides,
  },
  type: "study.scout_sent",
});

const quizPayload = JSON.stringify({
  checks: [
    { answerKey: null, kind: "case", prompt: "延伸题一", rubric: "要点" },
    { answerKey: null, kind: "case", prompt: "延伸题二", rubric: "要点" },
    { answerKey: "答", kind: "recall", prompt: "延伸题三", rubric: "要点" },
  ],
});

const jsonResponse = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
    status: 200,
  });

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

describe("parseScoutCallback", () => {
  test("parses a scout button payload", () => {
    expect(parseScoutCallback("sc:quiz:2:ab12cd34")).toEqual({
      action: "quiz",
      digestId: "ab12cd34",
      index: 2,
    });
  });

  test("rejects malformed payloads", () => {
    expect(parseScoutCallback("st:save:0:ab12cd34")).toBeNull();
    expect(parseScoutCallback("sc:save:0:")).toBeNull();
    expect(parseScoutCallback("sc:nope:0:ab12cd34")).toBeNull();
    expect(parseScoutCallback("sc:save:40:ab12cd34")).toBeNull();
    expect(parseScoutCallback("sc:save:x:ab12cd34")).toBeNull();
    expect(parseScoutCallback("sc:save:0:zz")).toBeNull();
  });

  test("keeps callback data under the telegram limit", () => {
    expect(Buffer.byteLength(scoutCallbackData({ action: "later", digestId: DIGEST_ID, index: 0 }))).toBeLessThanOrEqual(64);
  });

  test("parses quiz responses into typed checks", () => {
    expect(toCheckSpecs(quizPayload)).toHaveLength(3);
    expect(toCheckSpecs("not json")).toBeNull();
  });
});

describe("applyStudyScoutAction", () => {
  const state = {
    chatContent: quizPayload,
    chatCalls: 0,
    fetchBodies: [] as Array<{ url?: string }>,
    saveCalls: [] as Parameters<typeof savePage>[0][],
  };

  const request: HttpClientShape["request"] = (input, init) => {
    const url = String(input);
    if (url.endsWith("/v1/tools/fetch")) {
      state.fetchBodies.push(JSON.parse(String(init?.body ?? "{}")) as { url?: string });
      return Effect.succeed(jsonResponse({ content: "文章正文", title: "页面标题" }));
    }
    if (url.includes("/chat/completions")) {
      state.chatCalls += 1;
      return Effect.succeed(
        jsonResponse({
          choices: [{ message: { content: state.chatContent } }],
        })
      );
    }
    return Effect.die(`unexpected request: ${url}`);
  };

  const testLayer = Layer.mergeAll(
    WebSearchService.layer.pipe(Layer.provide(HttpClient.layerTest({ request }))),
    ProviderService.layerTest({ request }),
    Layer.succeed(
      StudyPageSaver,
      StudyPageSaver.of({
        save: (input) => {
          state.saveCalls.push(input);
          return Effect.succeed({ documentId: "doc-1" });
        },
      })
    )
  ).pipe(Layer.provideMerge(testDatabaseLayer("study-scout-actions")));

  const seed = (input?: { events?: StudyNudgeEvent[]; nodes?: StudyPlanNode[]; provider?: boolean }) =>
    Effect.gen(function* () {
      state.chatContent = quizPayload;
      state.chatCalls = 0;
      state.fetchBodies = [];
      state.saveCalls = [];
      yield* reset();
      yield* seedTestProfile();
      yield* createGoal({
        autonomyMode: "collaborate",
        constraints: [],
        desiredOutcome: "掌握质量属性",
        horizon: "project",
        id: "goal-1",
        nextReviewAt: null,
        planVersion: 0,
        profileId: "profile-1",
        status: "active",
        successCriteria: [],
        title: "系统架构设计师",
      });
      if (input?.provider !== false) {
        yield* upsertProviderConfig("profile-1", "memory_reasoning", {
          apiKey: "sk_test",
          baseUrl: "https://api.deepseek.com",
          enabled: true,
          metadata: {},
          model: "test-model",
          protocol: "openai",
          provider: "deepseek",
        });
      }
      const nodes = input?.nodes === undefined ? [node()] : input.nodes;
      if (nodes.length > 0) {
        yield* createStudyPlan({
          nodes,
          plan: {
            diagnostics: [],
            goalId: "goal-1",
            id: "plan-1",
            profileId: "profile-1",
            status: "active",
            templateId: "system-architect-2026",
            version: 1,
          },
        });
      }
      for (const event of input?.events ?? [digestEvent()]) {
        yield* appendEvent("profile-1", event.type, event.payload);
      }
    });

  const latestNode = Effect.flatMap(getLatestStudyPlan({ goalId: "goal-1", status: "active" }), (plan) =>
    Effect.succeed(plan?.nodes.find((item) => item.id === "node-1"))
  );

  layer(testLayer)("applyStudyScoutAction layer", (it) => {
    it.effect("degrades gracefully when the digest is unknown", () =>
      Effect.gen(function* () {
        yield* seed({ events: [] });
        const result = yield* applyStudyScoutAction({
          action: "save",
          digestId: DIGEST_ID,
          index: 0,
          profileId: "profile-1",
        });
        expect(result?.stale).toBe(true);
        expect(result?.ack).toContain("过期");
        expect(yield* listEvents("profile-1")).toEqual([]);
        expect(state.saveCalls).toEqual([]);
      })
    );

    it.effect("degrades gracefully when the index is missing", () =>
      Effect.gen(function* () {
        yield* seed();
        const result = yield* applyStudyScoutAction({
          action: "save",
          digestId: DIGEST_ID,
          index: 5,
          profileId: "profile-1",
        });
        expect(result?.stale).toBe(true);
      })
    );

    it.effect("saves the page into the knowledge base", () =>
      Effect.gen(function* () {
        yield* seed();
        const result = yield* applyStudyScoutAction({
          action: "save",
          digestId: DIGEST_ID,
          index: 0,
          profileId: "profile-1",
        });
        expect(state.fetchBodies).toEqual([{ url: "https://zhihu.com/p/1" }]);
        expect(state.saveCalls[0]).toMatchObject({
          profileId: "profile-1",
          trustLevel: "imported",
          url: "https://zhihu.com/p/1",
        });
        const events = yield* listEvents("profile-1");
        expect(events.find((event) => event.type === "study.scout_saved")?.payload).toMatchObject({
          digestId: DIGEST_ID,
          documentId: "doc-1",
          goalId: "goal-1",
          lessonTitle: "质量属性场景",
          planNodeId: "node-1",
          url: "https://zhihu.com/p/1",
        });
        expect(result?.ack).toBe("已收藏到「质量属性场景」的资料里。");
        const updated = yield* latestNode;
        expect(updated?.enrichment?.resources).toEqual(["https://zhihu.com/p/1"]);
      })
    );

    it.effect("attaches the material to a lesson that was never enriched", () =>
      Effect.gen(function* () {
        yield* seed({ nodes: [node({ enrichment: null })] });
        const result = yield* applyStudyScoutAction({
          action: "save",
          digestId: DIGEST_ID,
          index: 0,
          profileId: "profile-1",
        });
        const updated = yield* latestNode;
        expect(updated?.enrichment).toMatchObject({
          checkSpecs: expect.any(Array),
          resources: ["https://zhihu.com/p/1"],
          source: "llm",
        });
        expect(updated?.enrichment?.checkSpecs).toHaveLength(3);
        expect(EffectResult.isSuccess(Schema.decodeUnknownResult(studyLessonEnrichmentSchema)(updated?.enrichment))).toBe(true);
        expect(result?.ack).toBe("已收藏到「质量属性场景」的资料里。");
      })
    );

    it.effect("saves without touching a lesson that has no usable checks", () =>
      Effect.gen(function* () {
        yield* seed({
          nodes: [node({ checkSpecs: [], enrichment: null })],
        });
        const result = yield* applyStudyScoutAction({
          action: "save",
          digestId: DIGEST_ID,
          index: 0,
          profileId: "profile-1",
        });
        const updated = yield* latestNode;
        expect(updated?.enrichment ?? null).toBeNull();
        const events = yield* listEvents("profile-1");
        expect(events.find((event) => event.type === "study.scout_saved")?.payload).toMatchObject({ planNodeId: "node-1" });
        expect(result?.ack).toBe("已收藏到知识库。");
      })
    );

    it.effect("still saves when the lesson has left the plan", () =>
      Effect.gen(function* () {
        yield* seed({ nodes: [] });
        const result = yield* applyStudyScoutAction({
          action: "save",
          digestId: DIGEST_ID,
          index: 0,
          profileId: "profile-1",
        });
        const events = yield* listEvents("profile-1");
        expect(events.find((event) => event.type === "study.scout_saved")?.payload).toMatchObject({ goalId: "goal-1", planNodeId: null });
        expect(result?.ack).toBe("已收藏到知识库。");
      })
    );

    it.effect("records the item index and ignores a second save", () =>
      Effect.gen(function* () {
        yield* seed();
        const first = yield* applyStudyScoutAction({
          action: "save",
          digestId: DIGEST_ID,
          index: 0,
          profileId: "profile-1",
        });
        const second = yield* applyStudyScoutAction({
          action: "save",
          digestId: DIGEST_ID,
          index: 0,
          profileId: "profile-1",
        });
        expect(first?.ack).toBe("已收藏到「质量属性场景」的资料里。");
        expect(second?.ack).toBe("这一条已经处理过了。");
        expect(state.saveCalls).toHaveLength(1);
        const events = yield* listEvents("profile-1");
        expect(events.find((event) => event.type === "study.scout_saved")?.payload).toMatchObject({ digestId: DIGEST_ID, index: 0 });
      })
    );

    it.effect("ignores a second quiz for the same item", () =>
      Effect.gen(function* () {
        yield* seed();
        yield* applyStudyScoutAction({
          action: "quiz",
          digestId: DIGEST_ID,
          index: 0,
          profileId: "profile-1",
        });
        const second = yield* applyStudyScoutAction({
          action: "quiz",
          digestId: DIGEST_ID,
          index: 0,
          profileId: "profile-1",
        });
        expect(second?.ack).toBe("这一条已经处理过了。");
        expect(state.chatCalls).toBe(1);
      })
    );

    it.effect("refuses to save without a search provider", () =>
      Effect.gen(function* () {
        yield* seed({ provider: false });
        const result = yield* applyStudyScoutAction({
          action: "save",
          digestId: DIGEST_ID,
          index: 0,
          profileId: "profile-1",
        });
        expect(state.fetchBodies).toEqual([]);
        expect(state.saveCalls).toEqual([]);
        expect(result?.ack).toContain("密钥");
      })
    );

    it.effect("appends three derived checks to the lesson", () =>
      Effect.gen(function* () {
        yield* seed();
        const result = yield* applyStudyScoutAction({
          action: "quiz",
          digestId: DIGEST_ID,
          index: 0,
          profileId: "profile-1",
        });
        const updated = yield* latestNode;
        expect(updated?.enrichment?.checkSpecs).toHaveLength(6);
        expect(updated?.enrichment?.checkSpecs.map((spec) => spec.prompt)).toEqual(expect.arrayContaining(["延伸题一", "延伸题二", "延伸题三"]));
        const events = yield* listEvents("profile-1");
        expect(events.find((event) => event.type === "study.scout_quiz")?.payload).toMatchObject({ planNodeId: "node-1" });
        expect(result?.ack).toContain("互动自检");
      })
    );

    it.effect("does not add duplicate quiz checks", () =>
      Effect.gen(function* () {
        yield* seed({
          nodes: [
            node({
              enrichment: {
                ...enrichment(),
                checkSpecs: [
                  ...enrichment().checkSpecs,
                  {
                    answerKey: null,
                    id: "extra-1",
                    kind: "case",
                    prompt: "延伸题一",
                    rubric: "要点",
                  },
                ],
              },
            }),
          ],
        });
        yield* applyStudyScoutAction({
          action: "quiz",
          digestId: DIGEST_ID,
          index: 0,
          profileId: "profile-1",
        });
        const updated = yield* latestNode;
        const prompts = updated?.enrichment?.checkSpecs.map((spec) => spec.prompt) ?? [];
        expect(prompts.filter((prompt) => prompt === "延伸题一")).toHaveLength(1);
        expect(prompts).toHaveLength(6);
      })
    );

    it.effect("ignores a repeated quiz request", () =>
      Effect.gen(function* () {
        yield* seed({
          events: [
            digestEvent(),
            {
              createdAt: "2026-05-20T01:00:00.000Z",
              payload: { digestId: DIGEST_ID, index: 0 },
              type: "study.scout_quiz",
            },
          ],
        });
        const result = yield* applyStudyScoutAction({
          action: "quiz",
          digestId: DIGEST_ID,
          index: 0,
          profileId: "profile-1",
        });
        expect(state.chatCalls).toBe(0);
        expect(result?.ack).toContain("已经处理过");
      })
    );

    it.effect("records skip and later feedback with the suppression keys", () =>
      Effect.gen(function* () {
        yield* seed();
        yield* applyStudyScoutAction({
          action: "skip",
          digestId: DIGEST_ID,
          index: 0,
          profileId: "profile-1",
        });
        let events = yield* listEvents("profile-1");
        expect(events.find((event) => event.type === "study.scout_feedback")?.payload).toMatchObject({
          action: "skip",
          digestId: DIGEST_ID,
          host: "zhihu.com",
          index: 0,
          localDate: "2026-05-20",
          topicKey: "node-1",
        });
        yield* seed();
        const later = yield* applyStudyScoutAction({
          action: "later",
          digestId: DIGEST_ID,
          index: 1,
          profileId: "profile-1",
        });
        events = yield* listEvents("profile-1");
        expect(events.find((event) => event.type === "study.scout_feedback")?.payload).toMatchObject({ action: "later", index: 1 });
        expect(later?.ack).toBe("记下了，这类材料过几天再推。");
      })
    );
  });
});
