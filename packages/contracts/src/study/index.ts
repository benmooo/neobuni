import * as m from "../decision";
import * as channel from "../execution-layer/channel-target";
import * as k from "../execution-layer/schema-kit";
export const localDateSchema = k.rx(/^\d{4}-\d{2}-\d{2}$/, "Expected a local date (YYYY-MM-DD)");
export const localDateTimeSchema = k.rx(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/, "Expected a local date-time (YYYY-MM-DDTHH:mm)");
const clockTimeSchema = k.rx(/^\d{2}:\d{2}$/, "Expected a clock time (HH:mm)");
export const studyPaperSchema = k.csv("comprehensive,case,essay,shared");
export const studyNodeKindSchema = k.csv("phase,module,topic,lesson");
export const studyPlanStatusSchema = k.csv("draft,active,superseded");
export const studySessionStatusSchema = k.csv("planned,in_progress,completed,skipped,missed");
export const studyCheckKindSchema = k.csv("recall,mcq,case,essay,mock");
export const studyGradedBySchema = k.csv("deterministic,llm");
export const studyDiagnosticSeveritySchema = k.csv("error,warning");
export const studyPlanStyleSchema = k.struct({
  maxLessonMinutes: k.dflt(k.int(10, 60), 45),
  minLessonMinutes: k.dflt(k.int(5, 45), 20),
  reviewRatio: k.dflt(k.num(0, 0.6), 0.35),
});
export const studyStudyWindowSchema = k.refined(
  { start: clockTimeSchema, end: clockTimeSchema },
  (value) => value.start < value.end,
  "Study window start must be before end"
);
export const studyNudgeKindSchema = k.csv("daily_plan,review_due,session_due,streak_recovery,wrap_up");
export const studyNudgeSettingsSchema = k.struct({
  dailyPlan: k.dflt(k.bool, true),
  reviewDue: k.dflt(k.bool, true),
  sessionDue: k.dflt(k.bool, true),
  streakRecovery: k.dflt(k.bool, true),
  wrapUp: k.dflt(k.bool, true),
});
export const studyScoutSettingsSchema = k.struct({
  enabled: k.dflt(k.bool, true),
  perDay: k.dflt(k.int(1, 3), 2),
  siteAllowlist: k.dflt(k.list(k.t(120), { max: 8 }), []),
  minRerankScore: k.dflt(k.num(0, 3), 1.5),
});
export const studyGoalConfigSchema = k.struct({
  targetAt: k.iso,
  dailyMinutes: k.int(15, 480),
  studyWindow: studyStudyWindowSchema,
  restDays: k.dflt(k.list(k.int(0, 6), { max: 7 }), [0]),
  timezone: k.dflt(k.t(80), "Asia/Shanghai"),
  quietHours: k.dflt(k.nul(studyStudyWindowSchema), null),
  nudges: k.opt(studyNudgeSettingsSchema),
  scout: k.opt(studyScoutSettingsSchema),
  channels: k.dflt(k.list(channel.channelTargetSchema, { max: 4 }), []),
  syllabusTemplateId: k.t(120),
  planStyle: k.dflt(studyPlanStyleSchema, {
    maxLessonMinutes: 45,
    minLessonMinutes: 20,
    reviewRatio: 0.35,
  }),
});
export const studyCheckSpecSchema = k.struct({
  id: k.id,
  kind: k.csv("recall,mcq,case,essay"),
  prompt: k.t(4000),
  rubric: k.dflt(k.nul(k.pu(8000)), null),
  answerKey: k.dflt(k.nul(k.pu(4000)), null),
});
export const studyPlanDiagnosticSchema = k.struct({
  code: k.t(80),
  severity: studyDiagnosticSeveritySchema,
  nodeId: k.dflt(k.nul(k.id), null),
  message: k.t(500),
});
export const studyTemplateTopicSchema = k.struct({
  id: k.id,
  title: k.t(200),
  weight: k.unit,
  minutes: k.int(15, 600),
  learningGoal: k.t(500),
  how: k.list(k.t(300), { min: 1, max: 6 }),
  checkIdeas: k.list(k.t(300), { min: 1, max: 6 }),
  keywords: k.dflt(k.list(k.t(60), { max: 12 }), []),
});
export const studyTemplateModuleSchema = k.struct({
  id: k.id,
  title: k.t(200),
  paper: studyPaperSchema,
  weight: k.unit,
  topics: k.list(studyTemplateTopicSchema, { min: 1, max: 24 }),
});
export const studySyllabusTemplateSchema = k.struct({
  id: k.t(120),
  exam: k.t(200),
  level: k.csv("junior,intermediate,senior"),
  version: k.t(40),
  source: k.t(500),
  modules: k.list(studyTemplateModuleSchema, { min: 1, max: 32 }),
});
export const studyMaterialSectionSchema = k.struct({
  heading: k.t(120),
  body: k.t(6000),
});
export const studyMaterialExcerptSchema = k.struct({
  chapter: k.t(200),
  locator: k.t(300),
  page: k.posInt,
  pageEnd: k.dflt(k.nul(k.posInt), null),
  text: k.t(2000),
});
export const studyLessonMaterialSchema = k.struct({
  source: k.t(200),
  sections: k.list(studyMaterialSectionSchema, { min: 1, max: 6 }),
  excerpts: k.dflt(k.list(studyMaterialExcerptSchema, { max: 8 }), []),
  generatedAt: k.iso,
});
export const studyLessonEnrichmentSchema = k.struct({
  objective: k.t(2000),
  whatText: k.t(8000),
  howText: k.t(4000),
  checkSpecs: k.list(studyCheckSpecSchema, { min: 3, max: 6 }),
  resources: k.dflt(k.list(k.t(500), { max: 8 }), []),
  material: k.optNul(studyLessonMaterialSchema),
  enrichedAt: k.iso,
  source: k.literal("llm"),
});
export const studyPlanNodeSchema = k.struct({
  enrichment: k.optNul(studyLessonEnrichmentSchema),
  id: k.id,
  planId: k.id,
  parentId: k.nul(k.id),
  kind: studyNodeKindSchema,
  order: k.int(0),
  title: k.t(500),
  objective: k.nul(k.t(2000)),
  whatText: k.nul(k.t(8000)),
  howText: k.nul(k.t(4000)),
  resources: k.dflt(k.list(k.t(500), { max: 16 }), []),
  estimatedMinutes: k.int(0, 120),
  weight: k.unit,
  paper: studyPaperSchema,
  syllabusRefs: k.dflt(k.list(k.t(200), { max: 32 }), []),
  prerequisites: k.dflt(k.list(k.id, { max: 16 }), []),
  checkSpecs: k.dflt(k.list(studyCheckSpecSchema, { max: 5 }), []),
});
export const studyPlanSchema = k.struct({
  id: k.id,
  profileId: k.id,
  goalId: k.id,
  version: k.posInt,
  status: studyPlanStatusSchema,
  templateId: k.t(120),
  diagnostics: k.dflt(k.list(studyPlanDiagnosticSchema), []),
  createdAt: k.iso,
  activatedAt: k.nul(k.iso),
});
export const studyPlanViewSchema = k.struct({
  plan: studyPlanSchema,
  nodes: k.list(studyPlanNodeSchema),
});
export const studySessionSchema = k.struct({
  id: k.id,
  profileId: k.id,
  goalId: k.id,
  planNodeId: k.id,
  scheduledFor: localDateTimeSchema,
  timezone: k.t(80),
  durationMinutes: k.int(5, 480),
  status: studySessionStatusSchema,
  startedAt: k.nul(k.iso),
  completedAt: k.nul(k.iso),
  actualMinutes: k.nul(k.int(0, 480)),
  rescheduledFrom: k.nul(localDateTimeSchema),
  notes: k.nul(k.pu(4000)),
  createdAt: k.iso,
  updatedAt: k.iso,
});
export const studySessionWithNodeSchema = k.struct({
  session: studySessionSchema,
  node: studyPlanNodeSchema,
});
export const studyMasterySchema = k.struct({
  goalId: k.id,
  planNodeId: k.id,
  score: k.unit,
  confidence: k.unit,
  attempts: k.int(0),
  lastScore: k.nul(k.unit),
  lastAssessedAt: k.nul(k.iso),
  nextReviewAt: k.nul(localDateSchema),
  updatedAt: k.iso,
});
export const studyCheckSchema = k.struct({
  id: k.id,
  profileId: k.id,
  goalId: k.id,
  sessionId: k.nul(k.id),
  planNodeId: k.id,
  kind: studyCheckKindSchema,
  prompt: k.t(8000),
  answer: k.nul(k.pu(40_000)),
  rubric: k.nul(k.pu(8000)),
  score: k.nul(k.num(0)),
  maxScore: k.posNum,
  passed: k.nul(k.bool),
  gradedBy: k.nul(studyGradedBySchema),
  feedback: k.nul(k.pu(8000)),
  createdAt: k.iso,
});
export const studyPaperReadinessSchema = k.struct({
  paper: studyPaperSchema,
  coverage: k.unit,
  mastery: k.unit,
  mockScore: k.nul(k.num(0, 75)),
  readiness: k.unit,
});
export const studyProgressSchema = k.struct({
  goalId: k.id,
  generatedAt: k.iso,
  targetAt: k.iso,
  daysRemaining: k.int(0),
  coverage: k.unit,
  mastery: k.unit,
  overallReadiness: k.unit,
  sessionsCompleted: k.int(0),
  sessionsPlanned: k.int(0),
  dueSessions: k.int(0),
  adherenceRate: k.nul(k.unit),
  streakDays: k.int(0),
  totalMinutes: k.int(0),
  projectedCoverage: k.unit,
  minutesPerDayNeeded: k.num(0),
  perPaper: k.list(studyPaperReadinessSchema, { min: 1 }),
});
export const studyTodaySchema = k.struct({
  goalId: k.id,
  localDate: localDateSchema,
  primary: k.nul(studySessionWithNodeSchema),
  upcoming: k.list(studySessionWithNodeSchema, { max: 14 }),
  progress: studyProgressSchema,
});
export const studyActivityInputSchema = k.struct({
  goalId: k.id,
  days: k.dflt(k.int(7, 120), 28),
});
export const studyActivityDaySchema = k.struct({
  date: localDateSchema,
  plannedSessions: k.int(0),
  plannedMinutes: k.int(0),
  completedSessions: k.int(0),
  completedMinutes: k.int(0),
});
export const studyActivitySchema = k.struct({
  goalId: k.id,
  startDate: localDateSchema,
  localDate: localDateSchema,
  endDate: localDateSchema,
  days: k.list(studyActivityDaySchema),
});
export const studyGoalCreateSchema = k.struct({
  title: k.t(500),
  desiredOutcome: k.t(4000),
  autonomyMode: k.dflt(m.autonomyModeSchema, "collaborate"),
  config: studyGoalConfigSchema,
});
export const studyPlanGenerateSchema = k.struct({
  goalId: k.id,
  templateId: k.opt(k.t(120)),
  notes: k.opt(k.up(4000)),
});
export const studyReminderTestResultSchema = k.struct({
  channels: k.int(0),
  delivered: k.int(0),
  errors: k.list(k.str),
  preview: k.str,
});
export const studyScoutCandidateKindSchema = k.csv("article,news,outline,past-exam");
export const studyScoutCandidateSchema = k.struct({
  confidence: k.unit,
  host: k.t(120),
  kind: studyScoutCandidateKindSchema,
  publishedAt: k.nul(k.t()),
  summary: k.nul(k.str),
  title: k.t(300),
  topicKey: k.t(120),
  topicLabel: k.t(200),
  url: k.t(2000),
  why: k.up(200),
});
export const studyScoutRunResultSchema = k.struct({
  available: k.bool,
  candidateCount: k.int(0),
  errors: k.list(k.str),
  localDate: localDateSchema,
  picks: k.list(studyScoutCandidateSchema),
  queryCount: k.int(0),
  reason: k.nul(k.str),
});
export const studyScoutDigestItemSchema = k.struct({
  host: k.t(120),
  kind: studyScoutCandidateKindSchema,
  title: k.nul(k.up(300)),
  topicKey: k.t(120),
  url: k.t(2000),
});
export const studyScoutLatestSchema = k.struct({
  digest: k.nul(
    k.struct({
      digestId: k.t(64),
      items: k.list(studyScoutDigestItemSchema),
      localDate: localDateSchema,
      sentAt: k.iso,
    })
  ),
});
export const studySessionIdSchema = k.struct({ sessionId: k.id });
export const studySessionCompleteSchema = k.struct({
  sessionId: k.id,
  actualMinutes: k.int(0, 480),
  notes: k.opt(k.up(4000)),
});
export const studySessionRescheduleSchema = k.struct({
  sessionId: k.id,
  scheduledFor: localDateTimeSchema,
});
export const studySessionStartSchema = k.struct({
  goalId: k.id,
  planNodeId: k.id,
});
export const studyCheckAnswerSchema = k.struct({
  promptId: k.id,
  answer: k.t(40_000),
});
export const studyCheckSubmitSchema = k.struct({
  sessionId: k.id,
  answers: k.list(studyCheckAnswerSchema, { min: 1, max: 10 }),
});
export const studyCheckGradeItemSchema = k.struct({
  promptId: k.id,
  score: k.unit,
  passed: k.bool,
  feedback: k.pu(8000),
  missingPoints: k.dflt(k.list(k.pu(500), { max: 16 }), []),
});
export const studyCheckResultSchema = k.struct({
  checkIds: k.list(k.id, { min: 1 }),
  score: k.unit,
  maxScore: k.posNum,
  passed: k.bool,
  feedback: k.nul(k.pu(8000)),
  items: k.list(studyCheckGradeItemSchema, { min: 1 }),
  mastery: k.unit,
  nextReviewAt: k.nul(localDateSchema),
  needsReteach: k.bool,
});
export const studyProgressInputSchema = k.struct({ goalId: k.id });
export const studyGoalParamSchema = k.struct({ goalId: k.id });
export const studyLessonEnrichSchema = k.struct({
  force: k.dflt(k.bool, false),
  goalId: k.id,
  planNodeId: k.id,
});
export const studyGoalConfigUpdateSchema = k.struct({
  goalId: k.id,
  config: studyGoalConfigSchema,
});
export const studyPlanActivateSchema = k.struct({
  goalId: k.id,
  planId: k.id,
});
export type StudyActivity = k.Infer<typeof studyActivitySchema>;
export type StudyActivityDay = k.Infer<typeof studyActivityDaySchema>;
export type StudyActivityInput = k.Infer<typeof studyActivityInputSchema>;
export type StudyCheck = k.Infer<typeof studyCheckSchema>;
export type StudyCheckAnswer = k.Infer<typeof studyCheckAnswerSchema>;
export type StudyCheckGradeItem = k.Infer<typeof studyCheckGradeItemSchema>;
export type StudyCheckKind = k.Infer<typeof studyCheckKindSchema>;
export type StudyCheckResult = k.Infer<typeof studyCheckResultSchema>;
export type StudyCheckSpec = k.Infer<typeof studyCheckSpecSchema>;
export type StudyGoalConfig = k.Infer<typeof studyGoalConfigSchema>;
export type StudyGoalConfigUpdate = k.Infer<typeof studyGoalConfigUpdateSchema>;
export type StudyGoalCreate = k.Infer<typeof studyGoalCreateSchema>;
export type StudyGoalParam = k.Infer<typeof studyGoalParamSchema>;
export type StudyPlanActivate = k.Infer<typeof studyPlanActivateSchema>;
export type StudyLessonEnrich = k.Infer<typeof studyLessonEnrichSchema>;
export type StudyLessonEnrichment = k.Infer<typeof studyLessonEnrichmentSchema>;
export type StudyLessonMaterial = k.Infer<typeof studyLessonMaterialSchema>;
export type StudyMaterialExcerpt = k.Infer<typeof studyMaterialExcerptSchema>;
export type StudyMaterialSection = k.Infer<typeof studyMaterialSectionSchema>;
export type StudyMastery = k.Infer<typeof studyMasterySchema>;
export type StudyNodeKind = k.Infer<typeof studyNodeKindSchema>;
export type StudyNudgeKind = k.Infer<typeof studyNudgeKindSchema>;
export type StudyNudgeSettings = k.Infer<typeof studyNudgeSettingsSchema>;
export type StudyPaper = k.Infer<typeof studyPaperSchema>;
export type StudyPaperReadiness = k.Infer<typeof studyPaperReadinessSchema>;
export type StudyPlan = k.Infer<typeof studyPlanSchema>;
export type StudyPlanDiagnostic = k.Infer<typeof studyPlanDiagnosticSchema>;
export type StudyPlanGenerate = k.Infer<typeof studyPlanGenerateSchema>;
export type StudyPlanNode = k.Infer<typeof studyPlanNodeSchema>;
export type StudyPlanStyle = k.Infer<typeof studyPlanStyleSchema>;
export type StudyPlanView = k.Infer<typeof studyPlanViewSchema>;
export type StudyProgress = k.Infer<typeof studyProgressSchema>;
export type StudyReminderTestResult = k.Infer<typeof studyReminderTestResultSchema>;
export type StudyScoutCandidate = k.Infer<typeof studyScoutCandidateSchema>;
export type StudyScoutCandidateKind = k.Infer<typeof studyScoutCandidateKindSchema>;
export type StudyScoutDigestItem = k.Infer<typeof studyScoutDigestItemSchema>;
export type StudyScoutLatest = k.Infer<typeof studyScoutLatestSchema>;
export type StudyScoutRunResult = k.Infer<typeof studyScoutRunResultSchema>;
export type StudyScoutSettings = k.Infer<typeof studyScoutSettingsSchema>;
export type StudySession = k.Infer<typeof studySessionSchema>;
export type StudySessionStatus = k.Infer<typeof studySessionStatusSchema>;
export type StudySessionComplete = k.Infer<typeof studySessionCompleteSchema>;
export type StudySessionReschedule = k.Infer<typeof studySessionRescheduleSchema>;
export type StudySessionStart = k.Infer<typeof studySessionStartSchema>;
export type StudySessionWithNode = k.Infer<typeof studySessionWithNodeSchema>;
export type StudyToday = k.Infer<typeof studyTodaySchema>;
export type StudySyllabusTemplate = k.Infer<typeof studySyllabusTemplateSchema>;
export type StudyTemplateModule = k.Infer<typeof studyTemplateModuleSchema>;
export type StudyTemplateTopic = k.Infer<typeof studyTemplateTopicSchema>;
