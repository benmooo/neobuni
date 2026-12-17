import { expect, layer } from "@effect/vitest";
import { studySyllabusTemplateSchema } from "@neobuni/contracts";
import { buildStudyPlanDraft, systemArchitect2026Template } from "@neobuni/core";
import { Effect } from "effect";

import { decodeValue } from "../schema-codec";
import { resetTables, seedTestProfile, testDatabaseLayer } from "../testing/test-database";
import { createGoal } from "./goals";
import {
  activateStudyPlan,
  createStudyCheck,
  createStudyPlan,
  createStudySessions,
  getLatestStudyPlan,
  getStudyGoalConfig,
  getStudyPlan,
  getStudySession,
  listStudyChecks,
  listStudyMastery,
  listStudySessions,
  updateStudyNodeEnrichment,
  updateStudySession,
  upsertStudyGoalConfig,
  upsertStudyMastery,
} from "./study";

const reset = () =>
  resetTables("study_checks", "study_mastery", "study_sessions", "study_plan_nodes", "study_plans", "study_goal_configs", "goals", "profiles", "`user`");

const template = decodeValue(studySyllabusTemplateSchema, systemArchitect2026Template);

const config = {
  targetAt: "2027-05-23T00:00:00.000Z",
  dailyMinutes: 90,
  studyWindow: { start: "20:00", end: "22:30" },
  restDays: [0],
  timezone: "Asia/Shanghai",
  quietHours: null,
  channels: [],
  syllabusTemplateId: "system-architect-2026",
  planStyle: { maxLessonMinutes: 45, minLessonMinutes: 20, reviewRatio: 0.35 },
};

const makeGoal = () =>
  createGoal({
    profileId: "profile-1",
    title: "Pass the system architect exam",
    desiredOutcome: "Pass all three papers",
    status: "active",
    horizon: "project",
    successCriteria: [],
    constraints: [],
    autonomyMode: "collaborate",
    planVersion: 0,
    nextReviewAt: null,
  });

const createPlan = (goalId: string, planId: string, status: "draft" | "active") =>
  Effect.gen(function* () {
    const draft = buildStudyPlanDraft({ planId, template });
    yield* createStudyPlan({
      nodes: draft.nodes,
      plan: {
        diagnostics: draft.diagnostics,
        goalId,
        id: planId,
        profileId: "profile-1",
        status,
        templateId: template.id,
        version: 1,
      },
    });
    return draft;
  });

layer(testDatabaseLayer("study"))("study repositories", (it) => {
  it.effect("stores and reads the study goal config", () =>
    Effect.gen(function* () {
      yield* reset();
      yield* seedTestProfile({ email: "study@example.com", profileName: "Study Test" });
      const goal = yield* makeGoal();
      yield* upsertStudyGoalConfig({ config, goalId: goal.id, profileId: "profile-1" });
      expect(yield* getStudyGoalConfig(goal.id)).toMatchObject({
        dailyMinutes: 90,
        syllabusTemplateId: "system-architect-2026",
      });
    })
  );

  it.effect("persists a generated plan and activates it", () =>
    Effect.gen(function* () {
      yield* reset();
      yield* seedTestProfile({ email: "study@example.com", profileName: "Study Test" });
      const goal = yield* makeGoal();
      const planId = crypto.randomUUID();
      const draft = yield* createPlan(goal.id, planId, "draft");
      const latest = yield* getLatestStudyPlan({ goalId: goal.id });
      expect(latest?.plan.status).toBe("draft");
      expect(latest?.nodes.length).toBe(draft.nodes.length);
      expect(latest?.plan.diagnostics).toEqual(draft.diagnostics);
      const lesson = latest?.nodes.find((node) => node.kind === "lesson");
      expect(lesson).toBeDefined();
      if (lesson) {
        const enrichment = {
          checkSpecs: [
            { answerKey: "A", id: "c1", kind: "recall" as const, prompt: "Recall", rubric: null },
            { answerKey: null, id: "c2", kind: "case" as const, prompt: "Apply", rubric: "Points" },
            { answerKey: null, id: "c3", kind: "case" as const, prompt: "Transfer", rubric: "Points" },
          ],
          enrichedAt: "2026-10-25T00:00:00.000Z",
          howText: "Refined how",
          objective: "Refined objective",
          resources: [],
          source: "llm" as const,
          whatText: "Refined what",
        };
        const updated = yield* updateStudyNodeEnrichment({ enrichment, planNodeId: lesson.id });
        expect(updated?.enrichment).toMatchObject({ objective: "Refined objective", source: "llm" });
        const reread = yield* getStudyPlan(planId);
        expect(reread?.nodes.find((node) => node.id === lesson.id)?.enrichment).toMatchObject({
          whatText: "Refined what",
        });
      }
      const activated = yield* activateStudyPlan({ goalId: goal.id, planId });
      expect(activated?.plan.status).toBe("active");
      expect(activated?.plan.activatedAt).not.toBeNull();
      expect((yield* getStudyPlan(planId))?.plan.status).toBe("active");
    })
  );

  it.effect("persists sessions, checks and mastery", () =>
    Effect.gen(function* () {
      yield* reset();
      yield* seedTestProfile({ email: "study@example.com", profileName: "Study Test" });
      const goal = yield* makeGoal();
      const planId = crypto.randomUUID();
      const draft = yield* createPlan(goal.id, planId, "active");
      const lesson = draft.nodes.find((node) => node.kind === "lesson");
      expect(lesson).toBeDefined();
      const [session] = yield* createStudySessions([
        {
          actualMinutes: null,
          completedAt: null,
          durationMinutes: lesson?.estimatedMinutes ?? 40,
          goalId: goal.id,
          notes: null,
          planNodeId: lesson?.id ?? "",
          profileId: "profile-1",
          rescheduledFrom: null,
          scheduledFor: "2026-10-26T20:00",
          startedAt: null,
          status: "planned",
          timezone: config.timezone,
        },
      ]);
      expect(session?.status).toBe("planned");
      expect(yield* getStudySession(session?.id ?? "")).toMatchObject({
        planNodeId: lesson?.id,
      });
      const completed = yield* updateStudySession({
        sessionId: session?.id ?? "",
        patch: {
          actualMinutes: 42,
          completedAt: "2026-10-26T20:45:00.000Z",
          startedAt: "2026-10-26T20:00:00.000Z",
          status: "completed",
        },
      });
      expect(completed).toMatchObject({ actualMinutes: 42, status: "completed" });
      expect(yield* listStudySessions(goal.id)).toHaveLength(1);
      yield* createStudyCheck({
        answer: "An answer",
        feedback: "Good",
        goalId: goal.id,
        gradedBy: "deterministic",
        kind: "recall",
        maxScore: 1,
        passed: true,
        planNodeId: lesson?.id ?? "",
        profileId: "profile-1",
        prompt: "Recall",
        rubric: null,
        score: 0.8,
        sessionId: session?.id ?? null,
      });
      expect(yield* listStudyChecks(goal.id)).toHaveLength(1);
      yield* upsertStudyMastery({
        attempts: 1,
        confidence: 1 / 3,
        goalId: goal.id,
        lastAssessedAt: "2026-10-26T20:45:00.000Z",
        lastScore: 0.8,
        nextReviewAt: "2026-11-02",
        planNodeId: lesson?.id ?? "",
        score: 0.32,
      });
      yield* upsertStudyMastery({
        attempts: 2,
        confidence: 2 / 3,
        goalId: goal.id,
        lastAssessedAt: "2026-10-27T20:45:00.000Z",
        lastScore: 1,
        nextReviewAt: "2026-11-10",
        planNodeId: lesson?.id ?? "",
        score: 0.49,
      });
      const mastery = yield* listStudyMastery(goal.id);
      expect(mastery).toHaveLength(1);
      expect(mastery[0]).toMatchObject({ attempts: 2, score: 0.49 });
    })
  );
});
