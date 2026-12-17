import { procedure, procedureWithInput, requireOwned, routesFor } from "@neobuni/api/routers/shared";
import {
  type StudyGoalConfig,
  type StudyGoalCreate,
  type StudyPlanView,
  type StudyScoutLatest,
  type StudySession,
  type StudySessionWithNode,
  studyActivityInputSchema,
  studyCheckSubmitSchema,
  studyGoalConfigSchema,
  studyGoalConfigUpdateSchema,
  studyGoalCreateSchema,
  studyGoalParamSchema,
  studyLessonEnrichSchema,
  studyPlanActivateSchema,
  studyPlanGenerateSchema,
  studyProgressInputSchema,
  studyScoutDigestItemSchema,
  studyScoutLatestSchema,
  studySessionCompleteSchema,
  studySessionIdSchema,
  studySessionRescheduleSchema,
  studySessionStartSchema,
} from "@neobuni/contracts";
import {
  addLocalDays,
  buildStudyPlanDraft,
  computeStudyProgress,
  countStudyDays,
  diffLocalDays,
  getStudyTemplate,
  localClockInTimeZone,
  localDateInTimeZone,
  localDateOf,
  localDateTimeInTimeZone,
  scheduleStudySessions,
  selectNextStudySession,
} from "@neobuni/core";
import {
  activateStudyPlan,
  appendEvent,
  createGoal,
  createStudyPlan,
  createStudySessions,
  getGoal,
  getLatestStudyPlan,
  getStudyGoalConfig,
  getStudyPlan,
  getStudySession,
  listEvents,
  listGoals,
  listStudyChecks,
  listStudyMastery,
  listStudySessions,
  updateStudyNodeEnrichment,
  updateStudySession,
  upsertStudyGoalConfig,
  upsertStudyMastery,
} from "@neobuni/db";
import { ORPCError } from "@orpc/server";
import { Effect, Option, Schema } from "effect";

import { StudyPreconditionError, submitStudyCheck } from "../study/check-service";
import { enrichStudyLesson } from "../study/enrichment-service";
import { deliverStudyNudge } from "../study/nudge-actions";
import { previewStudyNudge } from "../study/nudge-service";
import { previewStudyScout } from "../study/scout-service";

const ACTIVITY_FUTURE_DAYS = 14;
const studyRoute = routesFor(["Study"]);
const routeSpecs = {
  listGoals: ["GET", "/study/goals", "List study goals", "Return active and paused goals that have a study configuration."],
  getGoal: ["GET", "/study/goals/{goalId}", "Get a study goal", "Return one study goal with its configuration, latest plan, mastery, and sessions."],
  createGoal: ["POST", "/study/goals", "Create a study goal", "Create a study goal plus its study configuration without generating a plan."],
  updateConfig: [
    "PATCH",
    "/study/goals/{goalId}/config",
    "Update study configuration",
    "Update the target date, daily minutes, study window, rest days, quiet hours, reminder channels, or plan style.",
  ],
  startGoal: ["POST", "/study/goals/start", "Start a study journey", "Create a study goal, generate its first plan, and activate the schedule in one call."],
  generatePlan: [
    "POST",
    "/study/goals/{goalId}/plan/generate",
    "Generate a study plan",
    "Generate a new draft plan version and carry mastery over by stable lesson key.",
  ],
  getPlan: ["GET", "/study/goals/{goalId}/plan", "Get the latest study plan", "Return the latest plan version with its full node tree."],
  activatePlan: [
    "POST",
    "/study/goals/{goalId}/plan/activate",
    "Activate a study plan",
    "Activate a draft plan and schedule its sessions. Fails when the plan cannot fit before the target date.",
  ],
  enrichLesson: [
    "POST",
    "/study/goals/{goalId}/lessons/{planNodeId}/enrich",
    "Refine a lesson with AI",
    "Rewrite one lesson's what/how and checks with the reasoning provider. Results are cached unless force is true.",
  ],
  today: ["GET", "/study/goals/{goalId}/today", "Get today's study step", "Return today's primary session, the upcoming sessions, and current progress."],
  activity: [
    "GET",
    "/study/goals/{goalId}/activity",
    "Get daily study activity",
    "Return planned and completed minutes per day for the trailing window plus the next two weeks.",
  ],
  progress: ["GET", "/study/goals/{goalId}/progress", "Get study progress", "Return coverage, mastery, per-paper readiness, and pace for the latest plan."],
  testReminder: [
    "POST",
    "/study/goals/{goalId}/reminders/test",
    "Send a test study reminder",
    "Deliver one preview nudge to the goal's configured channels so the reminder setup can be verified without waiting for the study window.",
  ],
  runScout: [
    "POST",
    "/study/goals/{goalId}/scout/run",
    "Preview researched study material",
    "Run the Study Scout pipeline for a goal and return the ranked shortlist without sending anything to the configured channels.",
  ],
  latestScout: [
    "GET",
    "/study/goals/{goalId}/scout/latest",
    "Get the last scout digest",
    "Return the most recent Study Scout digest that was delivered for the goal, or null when nothing has been sent yet.",
  ],
  submitChecks: [
    "POST",
    "/study/sessions/{sessionId}/checks",
    "Submit study checks",
    "Grade the lesson's checks, persist the results, update mastery, complete the session, and schedule the next review. Questions without an answer count as unattempted.",
  ],
  startSession: [
    "POST",
    "/study/goals/{goalId}/sessions/start",
    "Start a lesson session",
    "Open a lesson for study ahead of its slot. Reuses the pending session, reopens a skipped one, or creates a session for today, then returns it with its plan node.",
  ],
  completeSession: ["POST", "/study/sessions/{sessionId}/complete", "Complete a study session", "Mark a session complete without grading checks."],
  skipSession: ["POST", "/study/sessions/{sessionId}/skip", "Skip a study session", "Mark a session as skipped."],
  rescheduleSession: ["PATCH", "/study/sessions/{sessionId}", "Reschedule a study session", "Move a session to a new local date-time."],
} as const;
const route = <K extends keyof typeof routeSpecs>(key: K) => {
  const [method, path, summary, description] = routeSpecs[key];
  return studyRoute(method, path, summary, description);
};

type OrpcErrorCode = "BAD_GATEWAY" | "BAD_REQUEST" | "INTERNAL_SERVER_ERROR" | "NOT_FOUND" | "PRECONDITION_FAILED";
const orpcError = (code: OrpcErrorCode, message: string, data?: unknown) =>
  new ORPCError<string, unknown>(code, data === undefined ? { message } : { message, data });
const fail = (code: OrpcErrorCode, message: string, data?: unknown) => Effect.fail(orpcError(code, message, data));
const notFound = (message: string) => fail("NOT_FOUND", message);
const badRequest = (message: string) => fail("BAD_REQUEST", message);
const requireStudyGoal = (profileId: string, goalId: string) => requireOwned(getGoal(goalId), profileId, "goal", goalId, "Goal not found");
const mutableConfig = (config: unknown): StudyGoalConfig => Schema.decodeUnknownSync(studyGoalConfigSchema)(config);
const requireStudyConfig = (goalId: string) =>
  Effect.flatMap(getStudyGoalConfig(goalId), (config) =>
    config ? Effect.succeed(config) : fail("PRECONDITION_FAILED", "This goal has no study configuration")
  );
const requireActivePlan = (goalId: string) =>
  Effect.flatMap(getLatestStudyPlan({ goalId, status: "active" }), (plan) =>
    plan ? Effect.succeed(plan) : fail("PRECONDITION_FAILED", "The study plan is not active yet")
  );
const requireOwnedSession = (profileId: string, sessionId: string) =>
  requireOwned(getStudySession(sessionId), profileId, "session", sessionId, "Session not found");

const nowInTimezone = (config: StudyGoalConfig) => {
  const now = new Date();
  return {
    now,
    localDate: localDateInTimeZone(now, config.timezone),
    nowLocalDateTime: localDateTimeInTimeZone(now, config.timezone),
  };
};
const toSessionWithNode = (session: StudySession, nodesById: Map<string, StudyPlanView["nodes"][number]>): StudySessionWithNode | null => {
  const node = nodesById.get(session.planNodeId);
  return node ? { session, node } : null;
};
const decodeOption = <A>(schema: unknown, value: unknown): Option.Option<A> =>
  Schema.decodeUnknownOption(schema as Schema.ConstraintDecoder<unknown>)(value) as Option.Option<A>;

const computeProgress = Effect.fnUntraced(function* (input: { config: StudyGoalConfig; goalId: string; plan: StudyPlanView; sessions?: StudySession[] }) {
  const [sessions, mastery, checks] = yield* Effect.all(
    [input.sessions ? Effect.succeed(input.sessions) : listStudySessions(input.goalId), listStudyMastery(input.goalId), listStudyChecks(input.goalId)],
    { concurrency: "unbounded" }
  );
  const nodeIds = new Set(input.plan.nodes.map((node) => node.id));
  const planSessions = sessions.filter((session) => nodeIds.has(session.planNodeId));
  const { now, nowLocalDateTime } = nowInTimezone(input.config);
  return computeStudyProgress({
    checks,
    goalId: input.goalId,
    mastery,
    nodes: input.plan.nodes,
    now: now.toISOString(),
    nowLocalDateTime,
    reviewRatio: input.config.planStyle.reviewRatio,
    sessions: planSessions,
    targetAt: input.config.targetAt,
  });
});

const createStudyGoalRecord = Effect.fnUntraced(function* (input: {
  profileId: string;
  input: { title: string; desiredOutcome: string; autonomyMode: StudyGoalCreate["autonomyMode"]; config: unknown };
}) {
  const config = mutableConfig(input.input.config);
  const goal = yield* createGoal({
    profileId: input.profileId,
    title: input.input.title,
    desiredOutcome: input.input.desiredOutcome,
    status: "active",
    horizon: "project",
    successCriteria: [{ id: crypto.randomUUID(), description: `在 ${config.targetAt} 前通过考试`, satisfied: false }],
    constraints: [],
    autonomyMode: input.input.autonomyMode,
    planVersion: 0,
    nextReviewAt: null,
  });
  const stored = yield* upsertStudyGoalConfig({ config, goalId: goal.id, profileId: input.profileId });
  yield* appendEvent(input.profileId, "study.goal_created", {
    goalId: goal.id,
    targetAt: stored.targetAt,
    dailyMinutes: stored.dailyMinutes,
    syllabusTemplateId: stored.syllabusTemplateId,
  });
  return { config: stored, goal };
});

const generatePlanForGoal = Effect.fnUntraced(function* (input: { goalId: string; profileId: string; templateId?: string | undefined }) {
  yield* requireStudyGoal(input.profileId, input.goalId);
  const config = yield* requireStudyConfig(input.goalId);
  const template = getStudyTemplate(input.templateId ?? config.syllabusTemplateId);
  const [latest, previousMastery] = yield* Effect.all([getLatestStudyPlan({ goalId: input.goalId }), listStudyMastery(input.goalId)], {
    concurrency: "unbounded",
  });
  const version = (latest?.plan.version ?? 0) + 1;
  const planId = crypto.randomUUID();
  const { localDate } = nowInTimezone(config);
  const targetDate = config.targetAt.slice(0, 10);
  const availableMinutes = Math.max(1, countStudyDays({ endDate: targetDate, restDays: config.restDays, startDate: localDate })) * config.dailyMinutes;
  const draft = buildStudyPlanDraft({
    availableMinutes,
    maxLessonMinutes: config.planStyle.maxLessonMinutes,
    planId,
    template,
  });
  const plan = yield* createStudyPlan({
    nodes: draft.nodes,
    plan: {
      diagnostics: draft.diagnostics,
      goalId: input.goalId,
      id: planId,
      profileId: input.profileId,
      status: "draft",
      templateId: template.id,
      version,
    },
  });
  if (latest) {
    const oldById = new Map(latest.nodes.map((node) => [node.id, node]));
    const newByStableId = new Map(draft.nodes.map((node) => [node.id.slice(planId.length + 1), node]));
    const copies = previousMastery.flatMap((item) => {
      const oldNode = oldById.get(item.planNodeId);
      if (oldNode?.kind !== "lesson") {
        return [];
      }
      const newNode = newByStableId.get(oldNode.id.slice(latest.plan.id.length + 1));
      return newNode ? [{ ...item, planNodeId: newNode.id }] : [];
    });
    yield* Effect.forEach(
      copies,
      (copy) => {
        const { updatedAt: _updatedAt, ...mastery } = copy;
        return upsertStudyMastery(mastery);
      },
      { concurrency: 8, discard: true }
    );
  }
  yield* appendEvent(input.profileId, "study.plan_generated", {
    goalId: input.goalId,
    planId,
    version,
    lessonCount: draft.lessonCount,
    totalMinutes: draft.totalMinutes,
    errorCount: draft.diagnostics.filter((item) => item.severity === "error").length,
  });
  return { lessonCount: draft.lessonCount, plan: plan.plan, nodes: plan.nodes, totalMinutes: draft.totalMinutes };
});

const activatePlanForGoal = Effect.fnUntraced(function* (input: { goalId: string; planId: string; profileId: string }) {
  yield* requireStudyGoal(input.profileId, input.goalId);
  const config = yield* requireStudyConfig(input.goalId);
  const plan = yield* getStudyPlan(input.planId);
  if (!plan || plan.plan.goalId !== input.goalId) {
    return yield* notFound("Plan not found");
  }
  if (plan.plan.status === "superseded") {
    return yield* fail("PRECONDITION_FAILED", "A superseded plan cannot be activated");
  }
  const nodeIds = new Set(plan.nodes.map((node) => node.id));
  const [masteryRows, sessionRows] = yield* Effect.all([listStudyMastery(input.goalId), listStudySessions(input.goalId)], { concurrency: "unbounded" });
  const masteredNodeIds = new Set(masteryRows.filter((m) => m.score > 0 && nodeIds.has(m.planNodeId)).map((m) => m.planNodeId));
  const existing = sessionRows.filter((session) => nodeIds.has(session.planNodeId));
  if (existing.length > 0) {
    return { nodes: plan.nodes, plan: plan.plan, sessions: existing };
  }
  const { localDate, now } = nowInTimezone(config);
  const startDate = localClockInTimeZone(now, config.timezone) > config.studyWindow.end ? addLocalDays(localDate, 1) : localDate;
  const targetDate = config.targetAt.slice(0, 10);
  const days = Math.max(1, diffLocalDays(startDate, targetDate));
  const studyDays = Math.max(1, countStudyDays({ endDate: targetDate, restDays: config.restDays, startDate }));
  const lessonCount = plan.nodes.filter((node) => node.kind === "lesson").length;
  const scheduled = scheduleStudySessions({
    config,
    days,
    maxNewPerDay: Math.max(1, Math.ceil(lessonCount / studyDays)),
    nodes: plan.nodes,
    startDate,
  });
  if (scheduled.unscheduledLessonIds.length > 0) {
    return yield* fail("BAD_REQUEST", "The plan does not fit before the target date. Extend the deadline, add daily minutes, or reduce depth.", {
      unscheduledLessonIds: scheduled.unscheduledLessonIds,
      diagnostics: plan.plan.diagnostics,
    });
  }
  const activated = yield* activateStudyPlan({ goalId: input.goalId, planId: input.planId });
  const sessionDraft = {
    actualMinutes: null,
    completedAt: null,
    notes: null,
    profileId: input.profileId,
    rescheduledFrom: null,
    startedAt: null,
    status: "planned" as const,
  };
  const sessions = yield* createStudySessions(
    scheduled.sessions.map((session) => ({
      ...sessionDraft,
      durationMinutes: session.durationMinutes,
      goalId: input.goalId,
      planNodeId: session.planNodeId,
      scheduledFor: session.scheduledFor,
      timezone: session.timezone,
    }))
  );
  const reviewSessions = masteryRows.flatMap((mastery) => {
    if (!(masteredNodeIds.has(mastery.planNodeId) && mastery.nextReviewAt)) {
      return [];
    }
    const node = plan.nodes.find((item) => item.id === mastery.planNodeId);
    if (!node) {
      return [];
    }
    const reviewDate = mastery.nextReviewAt < startDate ? startDate : mastery.nextReviewAt;
    return [
      {
        ...sessionDraft,
        durationMinutes: Math.min(20, node.estimatedMinutes),
        goalId: input.goalId,
        notes: "间隔复习",
        planNodeId: node.id,
        scheduledFor: `${reviewDate}T${config.studyWindow.start}`,
        timezone: config.timezone,
      },
    ];
  });
  const reviewRows = reviewSessions.length > 0 ? yield* createStudySessions(reviewSessions) : [];
  const allSessions = [...sessions, ...reviewRows];
  yield* appendEvent(input.profileId, "study.plan_activated", {
    goalId: input.goalId,
    planId: input.planId,
    sessionCount: allSessions.length,
    reviewCount: reviewRows.length,
  });
  const view = activated ?? plan;
  return { nodes: view.nodes, plan: view.plan, sessions: allSessions };
});

export const studyRouter = {
  goals: {
    list: procedure("study.goals.list", route("listGoals"), (context) =>
      Effect.gen(function* () {
        const goals = (yield* listGoals(context.profileId)).filter((goal) => goal.status === "active" || goal.status === "paused");
        const rows = yield* Effect.forEach(goals, (goal) => getStudyGoalConfig(goal.id).pipe(Effect.map((config) => (config ? { config, goal } : null))), {
          concurrency: "unbounded",
        });
        return rows.filter((row): row is NonNullable<typeof row> => row !== null);
      })
    ),
    get: procedureWithInput("study.goals.get", route("getGoal"), studyGoalParamSchema, (input, context) =>
      Effect.gen(function* () {
        const goal = yield* requireStudyGoal(context.profileId, input.goalId);
        const config = yield* requireStudyConfig(input.goalId);
        const [plan, mastery, sessions] = yield* Effect.all(
          [getLatestStudyPlan({ goalId: input.goalId }), listStudyMastery(input.goalId), listStudySessions(input.goalId)],
          { concurrency: "unbounded" }
        );
        return { config, goal, mastery, plan, sessions };
      })
    ),
    create: procedureWithInput("study.goals.create", route("createGoal"), studyGoalCreateSchema, (input, context) =>
      createStudyGoalRecord({ input, profileId: context.profileId })
    ),
    updateConfig: procedureWithInput("study.goals.updateConfig", route("updateConfig"), studyGoalConfigUpdateSchema, (input, context) =>
      Effect.gen(function* () {
        const goal = yield* requireStudyGoal(context.profileId, input.goalId);
        const config = yield* upsertStudyGoalConfig({
          config: mutableConfig(input.config),
          goalId: goal.id,
          profileId: context.profileId,
        });
        yield* appendEvent(context.profileId, "study.config_updated", {
          goalId: goal.id,
          targetAt: config.targetAt,
          dailyMinutes: config.dailyMinutes,
          channels: config.channels.length,
        });
        return config;
      })
    ),
    start: procedureWithInput("study.goals.start", route("startGoal"), studyGoalCreateSchema, (input, context) =>
      Effect.gen(function* () {
        const created = yield* createStudyGoalRecord({ input, profileId: context.profileId });
        const generated = yield* generatePlanForGoal({ goalId: created.goal.id, profileId: context.profileId });
        const activated = yield* activatePlanForGoal({
          goalId: created.goal.id,
          planId: generated.plan.id,
          profileId: context.profileId,
        });
        return { ...created, ...generated, ...activated };
      })
    ),
  },
  plans: {
    generate: procedureWithInput("study.plans.generate", route("generatePlan"), studyPlanGenerateSchema, (input, context) =>
      generatePlanForGoal({ goalId: input.goalId, profileId: context.profileId, templateId: input.templateId })
    ),
    get: procedureWithInput("study.plans.get", route("getPlan"), studyGoalParamSchema, (input, context) =>
      requireStudyGoal(context.profileId, input.goalId).pipe(Effect.andThen(getLatestStudyPlan({ goalId: input.goalId })))
    ),
    activate: procedureWithInput("study.plans.activate", route("activatePlan"), studyPlanActivateSchema, (input, context) =>
      activatePlanForGoal({ goalId: input.goalId, planId: input.planId, profileId: context.profileId })
    ),
  },
  lessons: {
    enrich: procedureWithInput("study.lessons.enrich", route("enrichLesson"), studyLessonEnrichSchema, (input, context) =>
      Effect.gen(function* () {
        const goal = yield* requireStudyGoal(context.profileId, input.goalId);
        const plan = yield* getLatestStudyPlan({ goalId: input.goalId });
        if (!plan) {
          return yield* notFound("Plan not found");
        }
        const node = plan.nodes.find((item) => item.id === input.planNodeId);
        if (!node) {
          return yield* notFound("Lesson not found");
        }
        if (node.kind !== "lesson") {
          return yield* badRequest("Only lessons can be refined");
        }
        if (node.enrichment && !input.force) {
          return { enrichment: node.enrichment, materialStatus: "not_requested", node };
        }
        const outcome = yield* enrichStudyLesson({
          desiredOutcome: goal.desiredOutcome,
          goalTitle: goal.title,
          node,
          profileId: context.profileId,
        });
        if (outcome.status === "missing_provider") {
          return yield* fail("PRECONDITION_FAILED", "Configure a reasoning provider to refine lessons, then try again.");
        }
        if (outcome.status === "provider_error") {
          return yield* fail("BAD_GATEWAY", `Reasoning provider failed: ${outcome.message}`);
        }
        const { enrichment } = outcome;
        const updated = yield* updateStudyNodeEnrichment({ enrichment, planNodeId: node.id });
        if (!updated) {
          return yield* notFound("Lesson not found");
        }
        yield* appendEvent(context.profileId, "study.lesson_enriched", {
          goalId: input.goalId,
          planId: plan.plan.id,
          planNodeId: node.id,
        });
        return { enrichment, materialStatus: outcome.materialStatus, node: updated };
      })
    ),
  },
  today: procedureWithInput("study.today", route("today"), studyGoalParamSchema, (input, context) =>
    Effect.gen(function* () {
      yield* requireStudyGoal(context.profileId, input.goalId);
      const config = yield* requireStudyConfig(input.goalId);
      const plan = yield* requireActivePlan(input.goalId);
      const nodesById = new Map(plan.nodes.map((node) => [node.id, node] as const));
      const sessions = (yield* listStudySessions(input.goalId))
        .filter((session) => nodesById.has(session.planNodeId))
        .sort((left, right) => left.scheduledFor.localeCompare(right.scheduledFor));
      const { localDate, nowLocalDateTime } = nowInTimezone(config);
      const next = selectNextStudySession({ nowLocalDateTime, sessions });
      const primary = next && localDateOf(next.scheduledFor) <= localDate ? toSessionWithNode(next, nodesById) : null;
      const upcoming = sessions
        .filter((session) => session.status === "planned" || session.status === "in_progress")
        .slice(0, 14)
        .map((session) => toSessionWithNode(session, nodesById))
        .filter((item): item is StudySessionWithNode => item !== null);
      return {
        goalId: input.goalId,
        localDate,
        primary,
        upcoming,
        progress: yield* computeProgress({ config, goalId: input.goalId, plan, sessions }),
      };
    })
  ),
  activity: procedureWithInput("study.activity", route("activity"), studyActivityInputSchema, (input, context) =>
    Effect.gen(function* () {
      yield* requireStudyGoal(context.profileId, input.goalId);
      const config = yield* requireStudyConfig(input.goalId);
      const plan = yield* requireActivePlan(input.goalId);
      const nodeIds = new Set(plan.nodes.map((node) => node.id));
      const sessions = (yield* listStudySessions(input.goalId)).filter((session) => nodeIds.has(session.planNodeId));
      const { localDate } = nowInTimezone(config);
      const startDate = addLocalDays(localDate, -(input.days - 1));
      const endDate = addLocalDays(localDate, ACTIVITY_FUTURE_DAYS);
      const buckets = new Map<string, { completedMinutes: number; completedSessions: number; date: string; plannedMinutes: number; plannedSessions: number }>();
      for (let cursor = startDate; cursor <= endDate; cursor = addLocalDays(cursor, 1)) {
        buckets.set(cursor, {
          date: cursor,
          plannedSessions: 0,
          plannedMinutes: 0,
          completedSessions: 0,
          completedMinutes: 0,
        });
      }
      for (const session of sessions) {
        const bucket = buckets.get(localDateOf(session.scheduledFor));
        if (!bucket) {
          continue;
        }
        if (session.status !== "skipped" && session.status !== "missed") {
          bucket.plannedSessions += 1;
          bucket.plannedMinutes += session.durationMinutes;
        }
        if (session.status === "completed") {
          bucket.completedSessions += 1;
          bucket.completedMinutes += session.actualMinutes ?? session.durationMinutes;
        }
      }
      return { goalId: input.goalId, startDate, localDate, endDate, days: [...buckets.values()] };
    })
  ),
  progress: procedureWithInput("study.progress", route("progress"), studyProgressInputSchema, (input, context) =>
    Effect.gen(function* () {
      yield* requireStudyGoal(context.profileId, input.goalId);
      const config = yield* requireStudyConfig(input.goalId);
      const plan = yield* getLatestStudyPlan({ goalId: input.goalId });
      if (!plan) {
        return yield* notFound("Plan not found");
      }
      return yield* computeProgress({ config, goalId: input.goalId, plan });
    })
  ),
  reminders: {
    test: procedureWithInput("study.reminders.test", route("testReminder"), studyGoalParamSchema, (input, context) =>
      Effect.gen(function* () {
        yield* requireStudyGoal(context.profileId, input.goalId);
        const config = yield* requireStudyConfig(input.goalId);
        const plan = yield* requireActivePlan(input.goalId);
        const nodeIds = new Set(plan.nodes.map((node) => node.id));
        const sessions = (yield* listStudySessions(input.goalId)).filter((session) => nodeIds.has(session.planNodeId));
        const nudge = previewStudyNudge({ config, nodes: plan.nodes, sessions });
        const result = yield* deliverStudyNudge({ channels: config.channels, nudge, profileId: context.profileId });
        yield* appendEvent(context.profileId, result.delivered > 0 ? "study.nudge_sent" : "study.reminder_failed", {
          channels: config.channels.length,
          dedupeKey: "test",
          delivered: result.delivered,
          errors: result.errors,
          goalId: input.goalId,
          kind: "daily_plan",
          test: true,
        });
        return { channels: config.channels.length, delivered: result.delivered, errors: result.errors, preview: nudge.text };
      })
    ),
  },
  scout: {
    run: procedureWithInput("study.scout.run", route("runScout"), studyGoalParamSchema, (input, context) =>
      Effect.gen(function* () {
        yield* requireStudyGoal(context.profileId, input.goalId);
        const config = yield* requireStudyConfig(input.goalId);
        yield* requireActivePlan(input.goalId);
        return yield* previewStudyScout({
          goalId: input.goalId,
          localDate: localDateInTimeZone(new Date(), config.timezone),
          profileId: context.profileId,
          settings: config.scout,
        });
      })
    ),
    latest: procedureWithInput("study.scout.latest", route("latestScout"), studyGoalParamSchema, (input, context) =>
      Effect.gen(function* () {
        yield* requireStudyGoal(context.profileId, input.goalId);
        const events = yield* listEvents(context.profileId);
        const sent = events.find((event) => event.type === "study.scout_sent" && event.payload.goalId === input.goalId);
        if (!sent) {
          return { digest: null };
        }
        const items = Array.isArray(sent.payload.items)
          ? sent.payload.items.filter((item) => Option.isSome(decodeOption(studyScoutDigestItemSchema, item)))
          : [];
        const parsed = decodeOption<StudyScoutLatest>(studyScoutLatestSchema, {
          digest: {
            digestId: sent.payload.digestId,
            items,
            localDate: sent.payload.localDate,
            sentAt: sent.createdAt,
          },
        });
        return { digest: Option.isSome(parsed) ? parsed.value.digest : null };
      })
    ),
  },
  checks: {
    submit: procedureWithInput("study.checks.submit", route("submitChecks"), studyCheckSubmitSchema, (input, context) =>
      submitStudyCheck({
        answers: input.answers.map((answer) => ({ answer: answer.answer, promptId: answer.promptId })),
        profileId: context.profileId,
        sessionId: input.sessionId,
      }).pipe(Effect.mapError((error) => (error instanceof StudyPreconditionError ? orpcError("PRECONDITION_FAILED", error.message) : error)))
    ),
  },
  sessions: {
    start: procedureWithInput("study.sessions.start", route("startSession"), studySessionStartSchema, (input, context) =>
      Effect.gen(function* () {
        yield* requireStudyGoal(context.profileId, input.goalId);
        const config = yield* requireStudyConfig(input.goalId);
        const plan = yield* requireActivePlan(input.goalId);
        const node = plan.nodes.find((item) => item.id === input.planNodeId);
        if (!node) {
          return yield* notFound("Lesson not found");
        }
        if (node.kind !== "lesson") {
          return yield* badRequest("Only lessons can be started");
        }
        const sessions = (yield* listStudySessions(input.goalId))
          .filter((session) => session.planNodeId === node.id)
          .sort((left, right) => left.scheduledFor.localeCompare(right.scheduledFor));
        const existing =
          sessions.find((session) => session.status === "in_progress") ??
          sessions.find((session) => session.status === "planned") ??
          sessions.find((session) => session.status === "skipped" || session.status === "missed") ??
          sessions.at(-1) ??
          null;
        const now = new Date().toISOString();
        if (!existing) {
          const { localDate } = nowInTimezone(config);
          const [created] = yield* createStudySessions([
            {
              actualMinutes: null,
              completedAt: null,
              durationMinutes: node.estimatedMinutes,
              goalId: input.goalId,
              notes: null,
              planNodeId: node.id,
              profileId: context.profileId,
              rescheduledFrom: null,
              scheduledFor: `${localDate}T${config.studyWindow.start}`,
              startedAt: now,
              status: "in_progress",
              timezone: config.timezone,
            },
          ]);
          if (!created) {
            return yield* fail("INTERNAL_SERVER_ERROR", "Could not start this lesson");
          }
          yield* appendEvent(context.profileId, "study.session_started", {
            goalId: input.goalId,
            planNodeId: node.id,
            sessionId: created.id,
          });
          return { node, session: created };
        }
        if (existing.status === "planned" || existing.status === "skipped" || existing.status === "missed") {
          const updated = yield* updateStudySession({
            sessionId: existing.id,
            patch: { startedAt: existing.startedAt ?? now, status: "in_progress" },
          });
          if (!updated) {
            return yield* notFound("Session not found");
          }
          return { node, session: updated };
        }
        return { node, session: existing };
      })
    ),
    complete: procedureWithInput("study.sessions.complete", route("completeSession"), studySessionCompleteSchema, (input, context) =>
      Effect.gen(function* () {
        const session = yield* requireOwnedSession(context.profileId, input.sessionId);
        const now = new Date().toISOString();
        const updated = yield* updateStudySession({
          sessionId: input.sessionId,
          patch: {
            actualMinutes: input.actualMinutes,
            completedAt: now,
            notes: input.notes ?? null,
            startedAt: session.startedAt ?? now,
            status: "completed",
          },
        });
        if (!updated) {
          return yield* notFound("Session not found");
        }
        return updated;
      })
    ),
    skip: procedureWithInput("study.sessions.skip", route("skipSession"), studySessionIdSchema, (input, context) =>
      requireOwnedSession(context.profileId, input.sessionId).pipe(
        Effect.andThen(updateStudySession({ sessionId: input.sessionId, patch: { status: "skipped" } }))
      )
    ),
    reschedule: procedureWithInput("study.sessions.reschedule", route("rescheduleSession"), studySessionRescheduleSchema, (input, context) =>
      Effect.gen(function* () {
        const session = yield* requireOwnedSession(context.profileId, input.sessionId);
        return yield* updateStudySession({
          sessionId: input.sessionId,
          patch: { rescheduledFrom: session.scheduledFor, scheduledFor: input.scheduledFor, status: "planned" },
        });
      })
    ),
  },
};
