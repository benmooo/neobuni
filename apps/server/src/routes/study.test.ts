import { describe, expect, layer } from "@effect/vitest";
import type { Context } from "@neobuni/api/context";
import {
  createGoal,
  createStudyPlan,
  createStudySessions,
  Database,
  getGoal,
  getLatestStudyPlan,
  getStudyGoalConfig,
  getStudySession,
  listEvents,
  listStudyChecks,
  listStudyMastery,
  listStudySessions,
  updateStudyNodeEnrichment,
  upsertProviderConfig,
  upsertStudyGoalConfig,
} from "@neobuni/db";
import { resetTables, seedTestProfile, testDatabaseLayer } from "@neobuni/db/testing/test-database";
import { call, ORPCError } from "@orpc/server";
import { Effect, Layer } from "effect";

import type { HttpClientShape } from "../effect/http";
import { ProviderService } from "../providers/ProviderService";
import { studyRouter } from "../routers/study";

const config = {
  channels: [],
  dailyMinutes: 90,
  planStyle: {
    maxLessonMinutes: 45,
    minLessonMinutes: 20,
    reviewRatio: 0.35,
  },
  quietHours: null,
  restDays: [0],
  scout: {
    enabled: true,
    minRerankScore: 1.5,
    perDay: 2,
    siteAllowlist: [],
  },
  studyWindow: { end: "22:30", start: "20:00" },
  syllabusTemplateId: "system-architect-2026",
  targetAt: "2027-05-23T00:00:00.000Z",
  timezone: "Asia/Shanghai",
};

const jsonResponse = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
    status: 200,
  });

const state = {
  chatContent: "",
  requests: [] as Record<string, unknown>[],
};

const request: HttpClientShape["request"] = (_input, init) => {
  state.requests.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
  return Effect.succeed(jsonResponse({ choices: [{ message: { content: state.chatContent } }] }));
};

const testLayer = Layer.mergeAll(ProviderService.layerTest({ request }), testDatabaseLayer("study-routes"));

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

const makeContext = (database: Database["Service"], provider: ProviderService["Service"]): Context => ({
  profile: { id: "profile-1" } as never,
  profileId: "profile-1",
  runtime: {
    runPromise: <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      Effect.runPromise(effect.pipe(Effect.provideService(Database, database), Effect.provideService(ProviderService, provider)) as Effect.Effect<A, E, never>),
  },
  session: {
    session: { id: "session-1" },
    user: { id: "user-1" },
  } as never,
  userId: "user-1",
});

const captureOrpcError = async (run: () => Promise<unknown>): Promise<ORPCError<string, unknown>> => {
  try {
    await run();
  } catch (error) {
    if (error instanceof ORPCError) {
      return error;
    }
    throw error;
  }
  throw new Error("Expected procedure call to fail.");
};

const seedStudyBase = () =>
  Effect.gen(function* () {
    yield* reset();
    yield* seedTestProfile();
    const goal = yield* createGoal({
      autonomyMode: "collaborate",
      constraints: [],
      desiredOutcome: "Pass all three papers",
      horizon: "project",
      id: "goal-1",
      nextReviewAt: null,
      planVersion: 0,
      profileId: "profile-1",
      status: "active",
      successCriteria: [],
      title: "Pass the exam",
    });
    yield* upsertStudyGoalConfig({
      config: {
        ...config,
        planStyle: {
          maxLessonMinutes: 45,
          minLessonMinutes: 20,
          reviewRatio: 0.35,
        },
      },
      goalId: goal.id,
      profileId: "profile-1",
    });
    return goal;
  });

const baseNode = {
  checkSpecs: [
    { answerKey: null, id: "c1", kind: "recall" as const, prompt: "Recall", rubric: null },
    { answerKey: null, id: "c2", kind: "case" as const, prompt: "Apply", rubric: null },
    { answerKey: null, id: "c3", kind: "case" as const, prompt: "Transfer", rubric: null },
  ],
  enrichment: {
    checkSpecs: [
      { answerKey: null, id: "e1", kind: "recall" as const, prompt: "Enriched recall", rubric: null },
      { answerKey: null, id: "e2", kind: "case" as const, prompt: "Enriched apply", rubric: "Points" },
      { answerKey: null, id: "e3", kind: "case" as const, prompt: "Enriched transfer", rubric: "Points" },
    ],
    enrichedAt: "2026-10-25T00:00:00.000Z",
    howText: "Enriched how",
    material: null,
    objective: "Enriched objective",
    resources: [],
    source: "llm" as const,
    whatText: "Enriched what",
  },
  estimatedMinutes: 40,
  howText: "Enriched how",
  id: "lesson-1",
  kind: "lesson" as const,
  objective: "Explain quality attributes",
  order: 1,
  paper: "case" as const,
  parentId: null,
  planId: "plan-1",
  prerequisites: [],
  resources: [],
  syllabusRefs: ["topic.quality-attributes"],
  title: "Quality attributes",
  weight: 0.5,
  whatText: "Enriched what",
};

const createActivePlan = (nodes: (typeof baseNode)[]) =>
  createStudyPlan({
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

describe("study router", () => {
  layer(testLayer)("router procedures", (it) => {
    it.effect("creates a study goal and its config", () =>
      Effect.gen(function* () {
        yield* reset();
        yield* seedTestProfile();
        const database = yield* Database;
        const provider = yield* ProviderService;
        const result = yield* Effect.promise(() =>
          call(
            studyRouter.goals.create,
            {
              autonomyMode: "collaborate",
              config: {
                ...config,
                planStyle: {
                  maxLessonMinutes: 45,
                  minLessonMinutes: 20,
                  reviewRatio: 0.35,
                },
              },
              desiredOutcome: "Pass all three papers",
              title: "Pass the exam",
            },
            { context: makeContext(database, provider) }
          )
        );
        expect(result.goal).toMatchObject({ id: expect.any(String) });
        expect(result.config).toMatchObject({
          dailyMinutes: 90,
          syllabusTemplateId: "system-architect-2026",
        });
        const stored = yield* getGoal(result.goal.id);
        expect(stored).toMatchObject({
          profileId: "profile-1",
          status: "active",
          title: "Pass the exam",
        });
        expect(yield* getStudyGoalConfig(result.goal.id)).toMatchObject({
          dailyMinutes: 90,
        });
        const events = yield* listEvents("profile-1");
        expect(events.some((event) => event.type === "study.goal_created")).toBe(true);
      })
    );

    it.effect("generates a deterministic draft plan", () =>
      Effect.gen(function* () {
        yield* seedStudyBase();
        const database = yield* Database;
        const provider = yield* ProviderService;
        const result = yield* Effect.promise(() => call(studyRouter.plans.generate, { goalId: "goal-1" }, { context: makeContext(database, provider) }));
        expect(result.plan).toMatchObject({
          goalId: "goal-1",
          status: "draft",
        });
        expect(result.lessonCount).toBeGreaterThan(62);
        expect(result.nodes.length).toBeGreaterThan(result.lessonCount);
        expect(result.totalMinutes).toBeGreaterThan(0);
      })
    );

    it.effect("grades checks, writes mastery and completes the session", () =>
      Effect.gen(function* () {
        yield* seedStudyBase();
        yield* createActivePlan([baseNode]);
        yield* updateStudyNodeEnrichment({
          enrichment: baseNode.enrichment,
          planNodeId: "lesson-1",
        });
        yield* createStudySessions([
          {
            actualMinutes: null,
            completedAt: null,
            durationMinutes: 40,
            goalId: "goal-1",
            id: "session-1",
            notes: null,
            planNodeId: "lesson-1",
            profileId: "profile-1",
            rescheduledFrom: null,
            scheduledFor: "2026-10-26T20:30",
            startedAt: null,
            status: "planned",
            timezone: "Asia/Shanghai",
          },
        ]);
        yield* upsertProviderConfig("profile-1", "memory_reasoning", {
          apiKey: "test-key",
          baseUrl: "https://example.com/v1",
          enabled: true,
          metadata: {},
          model: "test-model",
          protocol: "openai",
          provider: "openai",
        });
        state.chatContent = JSON.stringify({
          grades: [
            { feedback: "Good", missingPoints: [], promptId: "e1", score: 0.8 },
            { feedback: "Good", missingPoints: [], promptId: "e2", score: 0.7 },
            { feedback: "Gap", missingPoints: ["x"], promptId: "e3", score: 0.4 },
          ],
        });
        state.requests = [];
        const database = yield* Database;
        const provider = yield* ProviderService;
        const result = yield* Effect.promise(() =>
          call(
            studyRouter.checks.submit,
            {
              answers: [
                { answer: "a1", promptId: "e1" },
                { answer: "a2", promptId: "e2" },
                { answer: "a3", promptId: "e3" },
              ],
              sessionId: "session-1",
            },
            { context: makeContext(database, provider) }
          )
        );
        expect(result).toMatchObject({
          maxScore: 1,
          needsReteach: false,
          passed: true,
        });
        expect(result.checkIds).toHaveLength(3);
        expect(result.items).toHaveLength(3);
        expect((state.requests[0]?.messages as Array<{ content: string }>)[1]?.content).toEqual(expect.stringContaining('"promptId":"e3"'));
        expect(yield* listStudyChecks("goal-1")).toHaveLength(3);
        const mastery = yield* listStudyMastery("goal-1");
        expect(mastery).toHaveLength(1);
        expect(mastery[0]?.score).toBeGreaterThan(0);
        const sessions = yield* listStudySessions("goal-1");
        expect(sessions.find((session) => session.id === "session-1")?.status).toBe("completed");
        expect(sessions.length).toBeGreaterThan(1);
        const updated = yield* getStudySession("session-1");
        expect(updated?.status).toBe("completed");
        expect((yield* getLatestStudyPlan({ goalId: "goal-1" }))?.plan.id).toBe("plan-1");
      })
    );

    it.effect("rejects a session that belongs to another profile", () =>
      Effect.gen(function* () {
        yield* seedStudyBase();
        yield* seedTestProfile({
          email: "other@example.com",
          profileId: "profile-2",
          userId: "user-2",
        });
        yield* createActivePlan([baseNode]);
        yield* createStudySessions([
          {
            actualMinutes: null,
            completedAt: null,
            durationMinutes: 40,
            goalId: "goal-1",
            id: "session-1",
            notes: null,
            planNodeId: "lesson-1",
            profileId: "profile-2",
            rescheduledFrom: null,
            scheduledFor: "2026-10-26T20:30",
            startedAt: null,
            status: "planned",
            timezone: "Asia/Shanghai",
          },
        ]);
        const database = yield* Database;
        const provider = yield* ProviderService;
        const error = yield* Effect.promise(() =>
          captureOrpcError(() =>
            call(studyRouter.sessions.complete, { actualMinutes: 40, sessionId: "session-1" }, { context: makeContext(database, provider) })
          )
        );
        expect(error.code).toBe("NOT_FOUND");
      })
    );
  });
});
