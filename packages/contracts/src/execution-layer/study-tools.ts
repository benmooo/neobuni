import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";
import * as m from "../study";

const primarySchema = Schema.Struct({
  how: Schema.NullOr(Schema.String),
  minutes: Schema.Int.check(Schema.isGreaterThan(0)),
  scheduledFor: Schema.String,
  title: Schema.String,
  what: Schema.NullOr(Schema.String),
});
export const studyTodayToolInputSchema = Schema.Struct({});
export const studyTodayOutputSchema = Schema.Struct({
  coverage: Schema.NullOr(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1))),
  daysRemaining: Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  goalId: Schema.NullOr(Schema.String),
  goalTitle: Schema.NullOr(Schema.String),
  primary: Schema.NullOr(primarySchema),
  readiness: Schema.NullOr(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1))),
  streakDays: Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
});
export const studyProgressToolInputSchema = Schema.Struct({});
const paperSchema = Schema.Struct({
  coverage: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  mastery: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  paper: Schema.NonEmptyString,
  readiness: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
});
export const studyProgressOutputSchema = Schema.Struct({
  coverage: Schema.NullOr(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1))),
  daysRemaining: Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  goalId: Schema.NullOr(Schema.String),
  goalTitle: Schema.NullOr(Schema.String),
  mastery: Schema.NullOr(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1))),
  minutesPerDayNeeded: Schema.NullOr(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))),
  overallReadiness: Schema.NullOr(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1))),
  perPaper: Schema.Array(paperSchema),
  projectedCoverage: Schema.NullOr(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1))),
  weakestPaper: Schema.NullOr(Schema.String),
});
export const studyQuizToolInputSchema = Schema.Struct({});
const quizReasonSchema = Schema.Literals(["no_active_goal", "no_session_due", "no_checks"]);
export const studyQuizQuestionSchema = Schema.Struct({
  id: Schema.NonEmptyString,
  kind: Schema.Literals(["recall", "mcq", "case", "essay"]),
  prompt: Schema.NonEmptyString,
});
export const studyQuizOutputSchema = Schema.Struct({
  available: Schema.Boolean,
  goalId: Schema.NullOr(Schema.String),
  lessonTitle: Schema.NullOr(Schema.String),
  objective: Schema.NullOr(Schema.String),
  questions: Schema.Array(studyQuizQuestionSchema),
  reason: Schema.NullOr(quizReasonSchema),
});
export const studyQuizSubmitToolInputSchema = Schema.Struct({
  answers: Schema.mutable(
    Schema.Array(
      Schema.Struct({
        answer: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(40_000)),
        promptId: Schema.NonEmptyString,
      })
    )
  ).check(Schema.isMinLength(1), Schema.isMaxLength(10)),
});
const submitReasonSchema = Schema.Literals(["no_active_goal", "no_session_due", "no_checks", "unknown_prompt"]);
export const studyQuizSubmitOutputSchema = Schema.Struct({
  submitted: Schema.Boolean,
  reason: Schema.NullOr(submitReasonSchema),
  result: Schema.NullOr(m.studyCheckResultSchema),
});
export const studyTodayDef = toolDefinition({
  name: "study_today",
  description: "Return today's study step for the active study goal: what to learn, how to learn it, the planned minutes, and the current readiness.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(studyTodayToolInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(studyTodayOutputSchema)),
});
export const studyProgressDef = toolDefinition({
  name: "study_progress",
  description: "Return study progress for the active study goal: coverage, mastery, per-paper readiness, the weakest paper, pace forecast, and days remaining.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(studyProgressToolInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(studyProgressOutputSchema)),
});
export const studyQuizDef = toolDefinition({
  name: "study_quiz",
  description:
    "Return the check questions for today's study lesson so you can quiz the learner. Ask every question, one at a time if needed, and collect the answers before calling study_quiz_submit. Rubrics and answer keys are never returned.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(studyQuizToolInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(studyQuizOutputSchema)),
});
export const studyQuizSubmitDef = toolDefinition({
  name: "study_quiz_submit",
  description:
    "Grade the learner's answers for today's study lesson and persist the result: writes the check rows, updates mastery, completes the session, and schedules the next review. Use only promptId values returned by study_quiz. Questions the learner did not answer count as unattempted.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(studyQuizSubmitToolInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(studyQuizSubmitOutputSchema)),
});
export type StudyProgressToolOutput = typeof studyProgressOutputSchema.Type;
export type StudyQuizSubmitToolOutput = typeof studyQuizSubmitOutputSchema.Type;
export type StudyQuizToolOutput = typeof studyQuizOutputSchema.Type;
export type StudyTodayToolOutput = typeof studyTodayOutputSchema.Type;
