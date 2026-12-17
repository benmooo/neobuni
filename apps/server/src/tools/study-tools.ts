import { studyProgressDef, studyQuizDef, studyQuizSubmitDef, studyTodayDef } from "@neobuni/contracts";
import { Effect } from "effect";

import { type SubmitStudyCheckInput, submitStudyCheck } from "../study/check-service";
import { loadStudySnapshot } from "../study/snapshot";
import { appendToolEvent, defineTool } from "./execute-tool";
import { getStudyCheckSpecs, resolveStudyQuizTarget, type StudyQuizSnapshot, toStudyQuizQuestions } from "./study-quiz-shared";
import type { ServerToolContext } from "./types";

interface StudyQuizDeps {
  loadStudySnapshot: (input: { now?: Date; profileId: string }) => Effect.Effect<StudyQuizSnapshot | null, unknown, unknown>;
}

interface StudyQuizSubmitDeps {
  loadStudySnapshot: StudyQuizDeps["loadStudySnapshot"];
  submitStudyCheck: (input: SubmitStudyCheckInput) => Effect.Effect<Effect.Success<ReturnType<typeof submitStudyCheck>>, unknown, unknown>;
}

const loadSnapshot = (context: ServerToolContext, deps?: Partial<StudyQuizDeps>) => {
  const load = deps?.loadStudySnapshot ?? loadStudySnapshot;
  return Effect.gen(function* () {
    const snapshot: StudyQuizSnapshot | null = yield* load({ now: new Date(context.referenceNow), profileId: context.profileId });
    return snapshot;
  });
};

const createStudyTodayTool = (context: ServerToolContext) =>
  defineTool(
    context,
    studyTodayDef,
    Effect.fnUntraced(function* () {
      const snapshot = yield* loadStudySnapshot({ now: new Date(context.referenceNow), profileId: context.profileId });
      yield* appendToolEvent(context, "tool.study_today", { hasGoal: snapshot !== null });
      if (!snapshot) {
        return { coverage: null, daysRemaining: null, goalId: null, goalTitle: null, primary: null, readiness: null, streakDays: null };
      }
      const node = snapshot.node;
      const session = snapshot.session;
      return {
        coverage: snapshot.progress.coverage,
        daysRemaining: snapshot.progress.daysRemaining,
        goalId: snapshot.goal.id,
        goalTitle: snapshot.goal.title,
        primary:
          node && session
            ? {
                how: node.enrichment?.howText ?? node.howText,
                minutes: session.durationMinutes,
                scheduledFor: session.scheduledFor,
                title: node.title,
                what: node.enrichment?.whatText ?? node.whatText,
              }
            : null,
        readiness: snapshot.progress.overallReadiness,
        streakDays: snapshot.progress.streakDays,
      };
    })
  );

const createStudyProgressTool = (context: ServerToolContext) =>
  defineTool(
    context,
    studyProgressDef,
    Effect.fnUntraced(function* () {
      const snapshot = yield* loadStudySnapshot({ now: new Date(context.referenceNow), profileId: context.profileId });
      yield* appendToolEvent(context, "tool.study_progress", { hasGoal: snapshot !== null });
      if (!snapshot) {
        return {
          coverage: null,
          daysRemaining: null,
          goalId: null,
          goalTitle: null,
          mastery: null,
          minutesPerDayNeeded: null,
          overallReadiness: null,
          perPaper: [],
          projectedCoverage: null,
          weakestPaper: null,
        };
      }
      const weakest = [...snapshot.progress.perPaper].sort((left, right) => left.readiness - right.readiness)[0];
      return {
        coverage: snapshot.progress.coverage,
        daysRemaining: snapshot.progress.daysRemaining,
        goalId: snapshot.goal.id,
        goalTitle: snapshot.goal.title,
        mastery: snapshot.progress.mastery,
        minutesPerDayNeeded: snapshot.progress.minutesPerDayNeeded,
        overallReadiness: snapshot.progress.overallReadiness,
        perPaper: snapshot.progress.perPaper.map((paper) => ({
          coverage: paper.coverage,
          mastery: paper.mastery,
          paper: paper.paper,
          readiness: paper.readiness,
        })),
        projectedCoverage: snapshot.progress.projectedCoverage,
        weakestPaper: weakest?.paper ?? null,
      };
    })
  );

const createStudyQuizTool = (context: ServerToolContext, deps?: Partial<StudyQuizDeps>) =>
  defineTool(
    context,
    studyQuizDef,
    Effect.fnUntraced(function* () {
      const snapshot = yield* loadSnapshot(context, deps);
      const { lesson, reason } = resolveStudyQuizTarget(snapshot);
      yield* appendToolEvent(context, "tool.study_quiz", { available: lesson !== null, goalId: snapshot?.goal.id ?? null, reason });
      if (!lesson) {
        return { available: false, goalId: snapshot?.goal.id ?? null, lessonTitle: null, objective: null, questions: [], reason };
      }
      return {
        available: true,
        goalId: snapshot?.goal.id ?? null,
        lessonTitle: lesson.title,
        objective: lesson.enrichment?.objective ?? lesson.objective,
        questions: toStudyQuizQuestions(lesson),
        reason: null,
      };
    })
  );

const createStudyQuizSubmitTool = (context: ServerToolContext, deps?: Partial<StudyQuizSubmitDeps>) =>
  defineTool(
    context,
    studyQuizSubmitDef,
    Effect.fnUntraced(function* (input) {
      const submit = deps?.submitStudyCheck ?? submitStudyCheck;
      const snapshot = yield* loadSnapshot(context, deps);
      const { lesson, reason, session } = resolveStudyQuizTarget(snapshot);
      if (!(lesson && session)) {
        yield* appendToolEvent(context, "tool.study_quiz_submit", { goalId: snapshot?.goal.id ?? null, reason, submitted: false });
        return { reason, result: null, submitted: false };
      }
      const knownPromptIds = new Set(getStudyCheckSpecs(lesson).map((spec) => spec.id));
      if (input.answers.some((answer) => !knownPromptIds.has(answer.promptId))) {
        yield* appendToolEvent(context, "tool.study_quiz_submit", {
          goalId: snapshot?.goal.id ?? null,
          planNodeId: lesson.id,
          reason: "unknown_prompt",
          submitted: false,
        });
        return { reason: "unknown_prompt" as const, result: null, submitted: false };
      }
      const result = yield* submit({ answers: [...input.answers], profileId: context.profileId, sessionId: session.id });
      yield* appendToolEvent(context, "tool.study_quiz_submit", {
        goalId: snapshot?.goal.id ?? null,
        needsReteach: result.needsReteach,
        passed: result.passed,
        planNodeId: lesson.id,
        reason: null,
        score: result.score,
        submitted: true,
      });
      return { reason: null, result, submitted: true };
    })
  );

export type { StudyQuizDeps, StudyQuizSubmitDeps };
export { createStudyProgressTool, createStudyQuizSubmitTool, createStudyQuizTool, createStudyTodayTool };
