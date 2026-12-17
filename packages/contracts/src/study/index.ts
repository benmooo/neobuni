import { Effect, Schema } from "effect";
import * as m from "../decision";
import * as channel from "../execution-layer/channel-target";
import { idSchema, isoDateTimeSchema } from "../platform/common/base";

export const localDateSchema = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/, { message: "Expected a local date (YYYY-MM-DD)" }));
export const localDateTimeSchema = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/, { message: "Expected a local date-time (YYYY-MM-DDTHH:mm)" })
);
const clockTimeSchema = Schema.String.check(Schema.isPattern(/^\d{2}:\d{2}$/, { message: "Expected a clock time (HH:mm)" }));
export const studyPaperSchema = Schema.Literals(["comprehensive", "case", "essay", "shared"]);
export const studyNodeKindSchema = Schema.Literals(["phase", "module", "topic", "lesson"]);
export const studyPlanStatusSchema = Schema.Literals(["draft", "active", "superseded"]);
export const studySessionStatusSchema = Schema.Literals(["planned", "in_progress", "completed", "skipped", "missed"]);
export const studyCheckKindSchema = Schema.Literals(["recall", "mcq", "case", "essay", "mock"]);
export const studyGradedBySchema = Schema.Literals(["deterministic", "llm"]);
export const studyDiagnosticSeveritySchema = Schema.Literals(["error", "warning"]);
export const studyPlanStyleSchema = Schema.Struct({
  maxLessonMinutes: Schema.Int.check(Schema.isGreaterThanOrEqualTo(10), Schema.isLessThanOrEqualTo(60)).pipe(Schema.withDecodingDefault(Effect.succeed(45))),
  minLessonMinutes: Schema.Int.check(Schema.isGreaterThanOrEqualTo(5), Schema.isLessThanOrEqualTo(45)).pipe(Schema.withDecodingDefault(Effect.succeed(20))),
  reviewRatio: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(0.6)).pipe(Schema.withDecodingDefault(Effect.succeed(0.35))),
});
export const studyStudyWindowSchema = Schema.Struct({ start: clockTimeSchema, end: clockTimeSchema }).check(
  Schema.makeFilter((value) => (value.start < value.end ? undefined : "Study window start must be before end"))
);
export const studyNudgeKindSchema = Schema.Literals(["daily_plan", "review_due", "session_due", "streak_recovery", "wrap_up"]);
export const studyNudgeSettingsSchema = Schema.Struct({
  dailyPlan: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  reviewDue: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  sessionDue: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  streakRecovery: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  wrapUp: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
});
export const studyScoutSettingsSchema = Schema.Struct({
  enabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  perDay: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(3)).pipe(Schema.withDecodingDefault(Effect.succeed(2))),
  siteAllowlist: Schema.mutable(Schema.Array(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120))))
    .check(Schema.isMaxLength(8))
    .pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  minRerankScore: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(3)).pipe(Schema.withDecodingDefault(Effect.succeed(1.5))),
});
export const studyGoalConfigSchema = Schema.Struct({
  targetAt: isoDateTimeSchema,
  dailyMinutes: Schema.Int.check(Schema.isGreaterThanOrEqualTo(15), Schema.isLessThanOrEqualTo(480)),
  studyWindow: studyStudyWindowSchema,
  restDays: Schema.mutable(Schema.Array(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(6))))
    .check(Schema.isMaxLength(7))
    .pipe(Schema.withDecodingDefault(Effect.succeed([0]))),
  timezone: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(80)).pipe(Schema.withDecodingDefault(Effect.succeed("Asia/Shanghai"))),
  quietHours: Schema.NullOr(studyStudyWindowSchema).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
  nudges: Schema.optional(studyNudgeSettingsSchema),
  scout: Schema.optional(studyScoutSettingsSchema),
  channels: Schema.Array(channel.channelTargetSchema)
    .check(Schema.isMaxLength(4))
    .pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  syllabusTemplateId: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  planStyle: studyPlanStyleSchema.pipe(
    Schema.withDecodingDefault(
      Effect.succeed({
        maxLessonMinutes: 45,
        minLessonMinutes: 20,
        reviewRatio: 0.35,
      })
    )
  ),
});
export const studyCheckSpecSchema = Schema.Struct({
  id: idSchema,
  kind: Schema.Literals(["recall", "mcq", "case", "essay"]),
  prompt: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(4000)),
  rubric: Schema.NullOr(Schema.String.check(Schema.isMaxLength(8000))).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
  answerKey: Schema.NullOr(Schema.String.check(Schema.isMaxLength(4000))).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
});
export const studyPlanDiagnosticSchema = Schema.Struct({
  code: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
  severity: studyDiagnosticSeveritySchema,
  nodeId: Schema.NullOr(idSchema).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
  message: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(500)),
});
export const studyTemplateTopicSchema = Schema.Struct({
  id: idSchema,
  title: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  weight: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  minutes: Schema.Int.check(Schema.isGreaterThanOrEqualTo(15), Schema.isLessThanOrEqualTo(600)),
  learningGoal: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(500)),
  how: Schema.Array(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(300))).check(Schema.isMinLength(1), Schema.isMaxLength(6)),
  checkIdeas: Schema.Array(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(300))).check(Schema.isMinLength(1), Schema.isMaxLength(6)),
  keywords: Schema.Array(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(60)))
    .check(Schema.isMaxLength(12))
    .pipe(Schema.withDecodingDefault(Effect.succeed([]))),
});
export const studyTemplateModuleSchema = Schema.Struct({
  id: idSchema,
  title: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  paper: studyPaperSchema,
  weight: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  topics: Schema.Array(studyTemplateTopicSchema).check(Schema.isMinLength(1), Schema.isMaxLength(24)),
});
export const studySyllabusTemplateSchema = Schema.Struct({
  id: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  exam: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  level: Schema.Literals(["junior", "intermediate", "senior"]),
  version: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(40)),
  source: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(500)),
  modules: Schema.Array(studyTemplateModuleSchema).check(Schema.isMinLength(1), Schema.isMaxLength(32)),
});
export const studyMaterialSectionSchema = Schema.Struct({
  heading: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  body: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(6000)),
});
export const studyMaterialExcerptSchema = Schema.Struct({
  chapter: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  locator: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(300)),
  page: Schema.Int.check(Schema.isGreaterThan(0)),
  pageEnd: Schema.NullOr(Schema.Int.check(Schema.isGreaterThan(0))).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
  text: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(2000)),
});
export const studyLessonMaterialSchema = Schema.Struct({
  source: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  sections: Schema.Array(studyMaterialSectionSchema).check(Schema.isMinLength(1), Schema.isMaxLength(6)),
  excerpts: Schema.Array(studyMaterialExcerptSchema)
    .check(Schema.isMaxLength(8))
    .pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  generatedAt: isoDateTimeSchema,
});
export const studyLessonEnrichmentSchema = Schema.Struct({
  objective: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(2000)),
  whatText: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(8000)),
  howText: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(4000)),
  checkSpecs: Schema.Array(studyCheckSpecSchema).check(Schema.isMinLength(3), Schema.isMaxLength(6)),
  resources: Schema.Array(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(500)))
    .check(Schema.isMaxLength(8))
    .pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  material: Schema.optional(Schema.NullOr(studyLessonMaterialSchema)),
  enrichedAt: isoDateTimeSchema,
  source: Schema.Literal("llm"),
});
export const studyPlanNodeSchema = Schema.Struct({
  enrichment: Schema.optional(Schema.NullOr(studyLessonEnrichmentSchema)),
  id: idSchema,
  planId: idSchema,
  parentId: Schema.NullOr(idSchema),
  kind: studyNodeKindSchema,
  order: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  title: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(500)),
  objective: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(2000))),
  whatText: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(8000))),
  howText: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(4000))),
  resources: Schema.Array(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(500)))
    .check(Schema.isMaxLength(16))
    .pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  estimatedMinutes: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(120)),
  weight: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  paper: studyPaperSchema,
  syllabusRefs: Schema.mutable(Schema.Array(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200))))
    .check(Schema.isMaxLength(32))
    .pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  prerequisites: Schema.Array(idSchema)
    .check(Schema.isMaxLength(16))
    .pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  checkSpecs: Schema.mutable(Schema.Array(studyCheckSpecSchema))
    .check(Schema.isMaxLength(5))
    .pipe(Schema.withDecodingDefault(Effect.succeed([]))),
});
export const studyPlanSchema = Schema.Struct({
  id: idSchema,
  profileId: idSchema,
  goalId: idSchema,
  version: Schema.Int.check(Schema.isGreaterThan(0)),
  status: studyPlanStatusSchema,
  templateId: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  diagnostics: Schema.Array(studyPlanDiagnosticSchema).pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  createdAt: isoDateTimeSchema,
  activatedAt: Schema.NullOr(isoDateTimeSchema),
});
export const studyPlanViewSchema = Schema.Struct({
  plan: studyPlanSchema,
  nodes: Schema.mutable(Schema.Array(studyPlanNodeSchema)),
});
export const studySessionSchema = Schema.Struct({
  id: idSchema,
  profileId: idSchema,
  goalId: idSchema,
  planNodeId: idSchema,
  scheduledFor: localDateTimeSchema,
  timezone: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
  durationMinutes: Schema.Int.check(Schema.isGreaterThanOrEqualTo(5), Schema.isLessThanOrEqualTo(480)),
  status: studySessionStatusSchema,
  startedAt: Schema.NullOr(isoDateTimeSchema),
  completedAt: Schema.NullOr(isoDateTimeSchema),
  actualMinutes: Schema.NullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(480))),
  rescheduledFrom: Schema.NullOr(localDateTimeSchema),
  notes: Schema.NullOr(Schema.String.check(Schema.isMaxLength(4000))),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export const studySessionWithNodeSchema = Schema.Struct({
  session: studySessionSchema,
  node: studyPlanNodeSchema,
});
export const studyMasterySchema = Schema.Struct({
  goalId: idSchema,
  planNodeId: idSchema,
  score: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  confidence: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  attempts: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  lastScore: Schema.NullOr(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1))),
  lastAssessedAt: Schema.NullOr(isoDateTimeSchema),
  nextReviewAt: Schema.NullOr(localDateSchema),
  updatedAt: isoDateTimeSchema,
});
export const studyCheckSchema = Schema.Struct({
  id: idSchema,
  profileId: idSchema,
  goalId: idSchema,
  sessionId: Schema.NullOr(idSchema),
  planNodeId: idSchema,
  kind: studyCheckKindSchema,
  prompt: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(8000)),
  answer: Schema.NullOr(Schema.String.check(Schema.isMaxLength(40_000))),
  rubric: Schema.NullOr(Schema.String.check(Schema.isMaxLength(8000))),
  score: Schema.NullOr(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))),
  maxScore: Schema.Finite.check(Schema.isGreaterThan(0)),
  passed: Schema.NullOr(Schema.Boolean),
  gradedBy: Schema.NullOr(studyGradedBySchema),
  feedback: Schema.NullOr(Schema.String.check(Schema.isMaxLength(8000))),
  createdAt: isoDateTimeSchema,
});
export const studyPaperReadinessSchema = Schema.Struct({
  paper: studyPaperSchema,
  coverage: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  mastery: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  mockScore: Schema.NullOr(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(75))),
  readiness: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
});
export const studyProgressSchema = Schema.Struct({
  goalId: idSchema,
  generatedAt: isoDateTimeSchema,
  targetAt: isoDateTimeSchema,
  daysRemaining: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  coverage: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  mastery: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  overallReadiness: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  sessionsCompleted: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  sessionsPlanned: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  dueSessions: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  adherenceRate: Schema.NullOr(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1))),
  streakDays: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  totalMinutes: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  projectedCoverage: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  minutesPerDayNeeded: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
  perPaper: Schema.Array(studyPaperReadinessSchema).check(Schema.isMinLength(1)),
});
export const studyTodaySchema = Schema.Struct({
  goalId: idSchema,
  localDate: localDateSchema,
  primary: Schema.NullOr(studySessionWithNodeSchema),
  upcoming: Schema.Array(studySessionWithNodeSchema).check(Schema.isMaxLength(14)),
  progress: studyProgressSchema,
});
export const studyActivityInputSchema = Schema.Struct({
  goalId: idSchema,
  days: Schema.Int.check(Schema.isGreaterThanOrEqualTo(7), Schema.isLessThanOrEqualTo(120)).pipe(Schema.withDecodingDefault(Effect.succeed(28))),
});
export const studyActivityDaySchema = Schema.Struct({
  date: localDateSchema,
  plannedSessions: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  plannedMinutes: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  completedSessions: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  completedMinutes: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});
export const studyActivitySchema = Schema.Struct({
  goalId: idSchema,
  startDate: localDateSchema,
  localDate: localDateSchema,
  endDate: localDateSchema,
  days: Schema.Array(studyActivityDaySchema),
});
export const studyGoalCreateSchema = Schema.Struct({
  title: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(500)),
  desiredOutcome: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(4000)),
  autonomyMode: m.autonomyModeSchema.pipe(Schema.withDecodingDefault(Effect.succeed("collaborate"))),
  config: studyGoalConfigSchema,
});
export const studyPlanGenerateSchema = Schema.Struct({
  goalId: idSchema,
  templateId: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120))),
  notes: Schema.optional(Schema.Trim.check(Schema.isMaxLength(4000))),
});
export const studyReminderTestResultSchema = Schema.Struct({
  channels: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  delivered: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  errors: Schema.Array(Schema.String),
  preview: Schema.String,
});
export const studyScoutCandidateKindSchema = Schema.Literals(["article", "news", "outline", "past-exam"]);
export const studyScoutCandidateSchema = Schema.Struct({
  confidence: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  host: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  kind: studyScoutCandidateKindSchema,
  publishedAt: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
  summary: Schema.NullOr(Schema.String),
  title: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(300)),
  topicKey: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  topicLabel: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  url: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(2000)),
  why: Schema.Trim.check(Schema.isMaxLength(200)),
});
export const studyScoutRunResultSchema = Schema.Struct({
  available: Schema.Boolean,
  candidateCount: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  errors: Schema.Array(Schema.String),
  localDate: localDateSchema,
  picks: Schema.Array(studyScoutCandidateSchema),
  queryCount: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  reason: Schema.NullOr(Schema.String),
});
export const studyScoutDigestItemSchema = Schema.Struct({
  host: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  kind: studyScoutCandidateKindSchema,
  title: Schema.NullOr(Schema.Trim.check(Schema.isMaxLength(300))),
  topicKey: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  url: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(2000)),
});
export const studyScoutLatestSchema = Schema.Struct({
  digest: Schema.NullOr(
    Schema.Struct({
      digestId: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(64)),
      items: Schema.Array(studyScoutDigestItemSchema),
      localDate: localDateSchema,
      sentAt: isoDateTimeSchema,
    })
  ),
});
export const studySessionIdSchema = Schema.Struct({ sessionId: idSchema });
export const studySessionCompleteSchema = Schema.Struct({
  sessionId: idSchema,
  actualMinutes: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(480)),
  notes: Schema.optional(Schema.Trim.check(Schema.isMaxLength(4000))),
});
export const studySessionRescheduleSchema = Schema.Struct({
  sessionId: idSchema,
  scheduledFor: localDateTimeSchema,
});
export const studySessionStartSchema = Schema.Struct({
  goalId: idSchema,
  planNodeId: idSchema,
});
export const studyCheckAnswerSchema = Schema.Struct({
  promptId: idSchema,
  answer: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(40_000)),
});
export const studyCheckSubmitSchema = Schema.Struct({
  sessionId: idSchema,
  answers: Schema.Array(studyCheckAnswerSchema).check(Schema.isMinLength(1), Schema.isMaxLength(10)),
});
export const studyCheckGradeItemSchema = Schema.Struct({
  promptId: idSchema,
  score: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  passed: Schema.Boolean,
  feedback: Schema.String.check(Schema.isMaxLength(8000)),
  missingPoints: Schema.Array(Schema.String.check(Schema.isMaxLength(500)))
    .check(Schema.isMaxLength(16))
    .pipe(Schema.withDecodingDefault(Effect.succeed([]))),
});
export const studyCheckResultSchema = Schema.Struct({
  checkIds: Schema.Array(idSchema).check(Schema.isMinLength(1)),
  score: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  maxScore: Schema.Finite.check(Schema.isGreaterThan(0)),
  passed: Schema.Boolean,
  feedback: Schema.NullOr(Schema.String.check(Schema.isMaxLength(8000))),
  items: Schema.Array(studyCheckGradeItemSchema).check(Schema.isMinLength(1)),
  mastery: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  nextReviewAt: Schema.NullOr(localDateSchema),
  needsReteach: Schema.Boolean,
});
export const studyProgressInputSchema = Schema.Struct({ goalId: idSchema });
export const studyGoalParamSchema = Schema.Struct({ goalId: idSchema });
export const studyLessonEnrichSchema = Schema.Struct({
  force: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  goalId: idSchema,
  planNodeId: idSchema,
});
export const studyGoalConfigUpdateSchema = Schema.Struct({
  goalId: idSchema,
  config: studyGoalConfigSchema,
});
export const studyPlanActivateSchema = Schema.Struct({
  goalId: idSchema,
  planId: idSchema,
});
export type StudyActivity = typeof studyActivitySchema.Type;
export type StudyActivityDay = typeof studyActivityDaySchema.Type;
export type StudyActivityInput = typeof studyActivityInputSchema.Type;
export type StudyCheck = typeof studyCheckSchema.Type;
export type StudyCheckAnswer = typeof studyCheckAnswerSchema.Type;
export type StudyCheckGradeItem = typeof studyCheckGradeItemSchema.Type;
export type StudyCheckKind = typeof studyCheckKindSchema.Type;
export type StudyCheckResult = typeof studyCheckResultSchema.Type;
export type StudyCheckSpec = typeof studyCheckSpecSchema.Type;
export type StudyGoalConfig = typeof studyGoalConfigSchema.Type;
export type StudyGoalConfigUpdate = typeof studyGoalConfigUpdateSchema.Type;
export type StudyGoalCreate = typeof studyGoalCreateSchema.Type;
export type StudyGoalParam = typeof studyGoalParamSchema.Type;
export type StudyPlanActivate = typeof studyPlanActivateSchema.Type;
export type StudyLessonEnrich = typeof studyLessonEnrichSchema.Type;
export type StudyLessonEnrichment = typeof studyLessonEnrichmentSchema.Type;
export type StudyLessonMaterial = typeof studyLessonMaterialSchema.Type;
export type StudyMaterialExcerpt = typeof studyMaterialExcerptSchema.Type;
export type StudyMaterialSection = typeof studyMaterialSectionSchema.Type;
export type StudyMastery = typeof studyMasterySchema.Type;
export type StudyNodeKind = typeof studyNodeKindSchema.Type;
export type StudyNudgeKind = typeof studyNudgeKindSchema.Type;
export type StudyNudgeSettings = typeof studyNudgeSettingsSchema.Type;
export type StudyPaper = typeof studyPaperSchema.Type;
export type StudyPaperReadiness = typeof studyPaperReadinessSchema.Type;
export type StudyPlan = typeof studyPlanSchema.Type;
export type StudyPlanDiagnostic = typeof studyPlanDiagnosticSchema.Type;
export type StudyPlanGenerate = typeof studyPlanGenerateSchema.Type;
export type StudyPlanNode = typeof studyPlanNodeSchema.Type;
export type StudyPlanStyle = typeof studyPlanStyleSchema.Type;
export type StudyPlanView = typeof studyPlanViewSchema.Type;
export type StudyProgress = typeof studyProgressSchema.Type;
export type StudyReminderTestResult = typeof studyReminderTestResultSchema.Type;
export type StudyScoutCandidate = typeof studyScoutCandidateSchema.Type;
export type StudyScoutCandidateKind = typeof studyScoutCandidateKindSchema.Type;
export type StudyScoutDigestItem = typeof studyScoutDigestItemSchema.Type;
export type StudyScoutLatest = typeof studyScoutLatestSchema.Type;
export type StudyScoutRunResult = typeof studyScoutRunResultSchema.Type;
export type StudyScoutSettings = typeof studyScoutSettingsSchema.Type;
export type StudySession = typeof studySessionSchema.Type;
export type StudySessionStatus = typeof studySessionStatusSchema.Type;
export type StudySessionComplete = typeof studySessionCompleteSchema.Type;
export type StudySessionReschedule = typeof studySessionRescheduleSchema.Type;
export type StudySessionStart = typeof studySessionStartSchema.Type;
export type StudySessionWithNode = typeof studySessionWithNodeSchema.Type;
export type StudyToday = typeof studyTodaySchema.Type;
export type StudySyllabusTemplate = typeof studySyllabusTemplateSchema.Type;
export type StudyTemplateModule = typeof studyTemplateModuleSchema.Type;
export type StudyTemplateTopic = typeof studyTemplateTopicSchema.Type;
