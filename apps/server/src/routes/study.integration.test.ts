import { describe, expect, layer } from "@effect/vitest";
import type { Context } from "@neobuni/api/context";
import { Database, listStudyChecks, listStudyMastery, listStudySessions } from "@neobuni/db";
import { resetTables, seedTestProfile, testDatabaseLayer } from "@neobuni/db/testing/test-database";
import { call } from "@orpc/server";
import { Effect, Layer } from "effect";

import { ProviderService } from "../providers/ProviderService";
import { studyRouter } from "../routers/study";

const testLayer = Layer.mergeAll(ProviderService.layerTest({}), testDatabaseLayer("study-router-integration"));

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
  studyWindow: { end: "22:30", start: "20:00" },
  syllabusTemplateId: "system-architect-2026",
  targetAt: "2027-05-23T00:00:00.000Z",
  timezone: "Asia/Shanghai",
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

describe("study router end to end", () => {
  layer(testLayer)("study journey", (it) => {
    it.effect("creates, schedules, checks and reviews a study goal", () =>
      Effect.gen(function* () {
        yield* reset();
        yield* seedTestProfile({
          createdAt: "2026-10-21T00:00:00.000Z",
          email: "study-router@example.com",
          profileName: "Study Router",
          updatedAt: "2026-10-21T00:00:00.000Z",
        });
        const database = yield* Database;
        const provider = yield* ProviderService;
        const context = makeContext(database, provider);
        const started = yield* Effect.promise(() =>
          call(
            studyRouter.goals.start,
            {
              autonomyMode: "collaborate",
              config,
              desiredOutcome: "Pass all three papers",
              title: "系统架构设计师",
            },
            { context }
          )
        );
        expect(started.goal.id).toBeTruthy();
        expect(started.plan.status).toBe("active");
        expect(started.sessions.length).toBeGreaterThan(100);

        const today = yield* Effect.promise(() => call(studyRouter.today, { goalId: started.goal.id }, { context }));
        expect(today.upcoming.length).toBeGreaterThan(0);
        expect(today.progress.coverage).toBe(0);

        const primary = today.primary ?? today.upcoming[0] ?? null;
        if (!primary) {
          throw new Error("Expected a session");
        }
        const answers = primary.node.checkSpecs.map((spec) => ({
          answer: "This is a sufficiently detailed answer that explains the idea, gives a concrete example, and names one trade-off.",
          promptId: spec.id,
        }));
        const graded = yield* Effect.promise(() => call(studyRouter.checks.submit, { answers, sessionId: primary.session.id }, { context }));
        expect(graded.passed).toBe(true);
        expect(graded.items).toHaveLength(primary.node.checkSpecs.length);
        expect(graded.mastery).toBeGreaterThan(0);
        expect(graded.nextReviewAt).not.toBeNull();

        const checks = yield* listStudyChecks(started.goal.id);
        expect(checks).toHaveLength(primary.node.checkSpecs.length);
        const mastery = yield* listStudyMastery(started.goal.id);
        expect(mastery).toHaveLength(1);
        const sessions = yield* listStudySessions(started.goal.id);
        expect(sessions.some((session) => session.status === "completed")).toBe(true);
        expect(sessions.length).toBeGreaterThan(started.sessions.length);

        const after = yield* Effect.promise(() => call(studyRouter.today, { goalId: started.goal.id }, { context }));
        expect(after.progress.coverage).toBeGreaterThan(0);
        expect(after.primary?.session.id).not.toBe(primary.session.id);
      })
    );
  });
});
