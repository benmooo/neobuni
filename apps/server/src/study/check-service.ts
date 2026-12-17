import { NotFoundError, Schema, type StudyCheckAnswer, type StudyCheckResult } from "@neobuni/contracts";
import { localDateOf, updateStudyMastery } from "@neobuni/core";
import {
  appendEvent,
  createStudyCheck,
  createStudySessions,
  getLatestStudyPlan,
  getStudyGoalConfig,
  getStudySession,
  listStudyMastery,
  listStudySessions,
  updateStudySession,
  upsertStudyMastery,
} from "@neobuni/db";
import { Effect } from "effect";

import { gradeStudyChecks } from "./grading-service";

interface SubmitStudyCheckInput {
  answers: StudyCheckAnswer[];
  profileId: string;
  sessionId: string;
}

class StudyPreconditionError extends Schema.TaggedError<StudyPreconditionError>()("StudyPreconditionError", { message: Schema.String }) {}

const submitStudyCheck = Effect.fn("study.submitStudyCheck")(function* (input: SubmitStudyCheckInput) {
  const session = yield* getStudySession(input.sessionId);
  if (!session || session.profileId !== input.profileId) {
    return yield* new NotFoundError({
      resource: "session",
      identifier: input.sessionId,
      message: "Session not found",
    });
  }
  const config = yield* getStudyGoalConfig(session.goalId);
  if (!config) {
    return yield* new StudyPreconditionError({
      message: "This goal has no study configuration",
    });
  }
  const plan = yield* getLatestStudyPlan({ goalId: session.goalId, status: "active" });
  if (!plan) {
    return yield* new StudyPreconditionError({
      message: "The study plan is not active yet",
    });
  }
  const node = plan.nodes.find((item) => item.id === session.planNodeId);
  if (!node) {
    return yield* new NotFoundError({
      resource: "lesson",
      identifier: session.planNodeId,
      message: "Lesson not found",
    });
  }
  const checkSpecs = node.enrichment?.checkSpecs ?? node.checkSpecs;
  if (checkSpecs.length === 0) {
    return yield* new StudyPreconditionError({ message: "This lesson has no checks" });
  }

  const answers = new Map(input.answers.map((answer) => [answer.promptId, answer.answer]));
  const graded = yield* gradeStudyChecks({
    checks: checkSpecs.map((spec) => ({
      answer: answers.get(spec.id) ?? "",
      id: spec.id,
      prompt: spec.prompt,
      rubric: spec.rubric,
    })),
    lessonTitle: node.title,
    objective: node.objective ?? node.title,
    profileId: input.profileId,
  });
  const now = new Date().toISOString();
  const specById = new Map(checkSpecs.map((spec) => [spec.id, spec] as const));
  const checkRows = yield* Effect.all(
    graded.grades.map((grade) => {
      const spec = specById.get(grade.promptId);
      return createStudyCheck({
        answer: answers.get(grade.promptId) ?? "",
        feedback: grade.feedback,
        goalId: session.goalId,
        gradedBy: graded.gradedBy,
        kind: spec?.kind ?? "recall",
        maxScore: 1,
        passed: grade.passed,
        planNodeId: node.id,
        profileId: input.profileId,
        prompt: spec?.prompt ?? grade.promptId,
        rubric: spec?.rubric ?? null,
        score: grade.score,
        sessionId: session.id,
      });
    }),
    { concurrency: "unbounded" }
  );
  const aggregate = graded.grades.reduce((sum, grade) => sum + grade.score, 0) / graded.grades.length;
  const passed = graded.grades.filter((grade) => grade.passed).length >= 2;
  const existingMastery = (yield* listStudyMastery(session.goalId)).find((item) => item.planNodeId === node.id);
  const mastery = updateStudyMastery({
    assessedAt: now,
    current: existingMastery
      ? {
          attempts: existingMastery.attempts,
          confidence: existingMastery.confidence,
          score: existingMastery.score,
        }
      : null,
    score: aggregate,
  });
  yield* upsertStudyMastery({ goalId: session.goalId, planNodeId: node.id, ...mastery });

  if (mastery.nextReviewAt) {
    const reviewDate = mastery.nextReviewAt;
    const existingSessions = yield* listStudySessions(session.goalId);
    const scheduled = existingSessions.some(
      (item) => item.planNodeId === node.id && item.status === "planned" && localDateOf(item.scheduledFor) === reviewDate
    );
    if (!scheduled) {
      yield* createStudySessions([
        {
          actualMinutes: null,
          completedAt: null,
          durationMinutes: Math.min(20, node.estimatedMinutes),
          goalId: session.goalId,
          notes: passed ? "间隔复习" : "检查未通过，自动安排重学",
          planNodeId: node.id,
          profileId: input.profileId,
          rescheduledFrom: null,
          scheduledFor: `${reviewDate}T${config.studyWindow.start}`,
          startedAt: null,
          status: "planned",
          timezone: config.timezone,
        },
      ]);
    }
  }

  if (session.status !== "completed") {
    yield* updateStudySession({
      sessionId: session.id,
      patch: {
        actualMinutes: session.durationMinutes,
        completedAt: now,
        startedAt: session.startedAt ?? now,
        status: "completed",
      },
    });
  }
  yield* appendEvent(input.profileId, "study.check_submitted", {
    goalId: session.goalId,
    sessionId: session.id,
    planNodeId: node.id,
    score: aggregate,
    passed,
    gradedBy: graded.gradedBy,
  });
  const result: StudyCheckResult = {
    checkIds: checkRows.map((row) => row.id),
    feedback: graded.grades.map((grade) => grade.feedback).join("\n"),
    items: graded.grades.map((grade) => ({
      feedback: grade.feedback,
      missingPoints: grade.missingPoints,
      passed: grade.passed,
      promptId: grade.promptId,
      score: grade.score,
    })),
    mastery: mastery.score,
    maxScore: 1,
    needsReteach: !passed || mastery.needsReteach,
    nextReviewAt: mastery.nextReviewAt,
    passed,
    score: aggregate,
  };
  return result;
});

export type { SubmitStudyCheckInput };
export { StudyPreconditionError, submitStudyCheck };
