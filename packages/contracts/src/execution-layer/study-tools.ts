import * as m from "../study";
import * as k from "./schema-kit";

const primarySchema = k.struct({
  how: k.nul(k.str),
  minutes: k.posInt,
  scheduledFor: k.str,
  title: k.str,
  what: k.nul(k.str),
});
export const studyTodayToolInputSchema = k.struct({});
export const studyTodayOutputSchema = k.struct({
  coverage: k.nul(k.unit),
  daysRemaining: k.nul(k.int(0)),
  goalId: k.nul(k.str),
  goalTitle: k.nul(k.str),
  primary: k.nul(primarySchema),
  readiness: k.nul(k.unit),
  streakDays: k.nul(k.int(0)),
});
export const studyProgressToolInputSchema = k.struct({});
const paperSchema = k.struct({
  coverage: k.unit,
  mastery: k.unit,
  paper: k.plain(),
  readiness: k.unit,
});
export const studyProgressOutputSchema = k.struct({
  coverage: k.nul(k.unit),
  daysRemaining: k.nul(k.int(0)),
  goalId: k.nul(k.str),
  goalTitle: k.nul(k.str),
  mastery: k.nul(k.unit),
  minutesPerDayNeeded: k.nul(k.num(0)),
  overallReadiness: k.nul(k.unit),
  perPaper: k.list(paperSchema),
  projectedCoverage: k.nul(k.unit),
  weakestPaper: k.nul(k.str),
});
export const studyQuizToolInputSchema = k.struct({});
const quizReasonSchema = k.csv("no_active_goal,no_session_due,no_checks");
export const studyQuizQuestionSchema = k.struct({
  id: k.plain(),
  kind: k.csv("recall,mcq,case,essay"),
  prompt: k.plain(),
});
export const studyQuizOutputSchema = k.struct({
  available: k.bool,
  goalId: k.nul(k.str),
  lessonTitle: k.nul(k.str),
  objective: k.nul(k.str),
  questions: k.list(studyQuizQuestionSchema),
  reason: k.nul(quizReasonSchema),
});
export const studyQuizSubmitToolInputSchema = k.struct({
  answers: k.list(
    k.struct({
      answer: k.t(40_000),
      promptId: k.plain(),
    }),
    { min: 1, max: 10 }
  ),
});
const submitReasonSchema = k.csv("no_active_goal,no_session_due,no_checks,unknown_prompt");
export const studyQuizSubmitOutputSchema = k.struct({
  submitted: k.bool,
  reason: k.nul(submitReasonSchema),
  result: k.nul(m.studyCheckResultSchema),
});
export const studyTodayDef = k.tool({
  name: "study_today",
  description: "Return today's study step for the active study goal: what to learn, how to learn it, the planned minutes, and the current readiness.",
  inputSchema: studyTodayToolInputSchema,
  outputSchema: studyTodayOutputSchema,
});
export const studyProgressDef = k.tool({
  name: "study_progress",
  description: "Return study progress for the active study goal: coverage, mastery, per-paper readiness, the weakest paper, pace forecast, and days remaining.",
  inputSchema: studyProgressToolInputSchema,
  outputSchema: studyProgressOutputSchema,
});
export const studyQuizDef = k.tool({
  name: "study_quiz",
  description:
    "Return the check questions for today's study lesson so you can quiz the learner. Ask every question, one at a time if needed, and collect the answers before calling study_quiz_submit. Rubrics and answer keys are never returned.",
  inputSchema: studyQuizToolInputSchema,
  outputSchema: studyQuizOutputSchema,
});
export const studyQuizSubmitDef = k.tool({
  name: "study_quiz_submit",
  description:
    "Grade the learner's answers for today's study lesson and persist the result: writes the check rows, updates mastery, completes the session, and schedules the next review. Use only promptId values returned by study_quiz. Questions the learner did not answer count as unattempted.",
  inputSchema: studyQuizSubmitToolInputSchema,
  outputSchema: studyQuizSubmitOutputSchema,
});
export type StudyProgressToolOutput = k.Infer<typeof studyProgressOutputSchema>;
export type StudyQuizSubmitToolOutput = k.Infer<typeof studyQuizSubmitOutputSchema>;
export type StudyQuizToolOutput = k.Infer<typeof studyQuizOutputSchema>;
export type StudyTodayToolOutput = k.Infer<typeof studyTodayOutputSchema>;
