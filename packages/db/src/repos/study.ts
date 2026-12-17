import {
  type StudyCheck,
  type StudyGoalConfig,
  type StudyLessonEnrichment,
  type StudyMastery,
  type StudyPlan,
  type StudyPlanNode,
  type StudySession,
  studyCheckKindSchema,
  studyCheckSpecSchema,
  studyGoalConfigSchema,
  studyGradedBySchema,
  studyLessonEnrichmentSchema,
  studyNodeKindSchema,
  studyPaperSchema,
  studyPlanDiagnosticSchema,
  studyPlanStatusSchema,
  studySessionStatusSchema,
} from "@neobuni/contracts";
import { and, asc, desc, eq } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { runQuery, runQueryFirstMap, runQueryMap, runWrite } from "../repo-helpers";
import { goalsTable, studyChecksTable, studyGoalConfigsTable, studyMasteryTable, studyPlanNodesTable, studyPlansTable, studySessionsTable } from "../schema";
import { decodeValue, encodeJson, jsonStringArraySchema, parseJson } from "../schema-codec";

const diagnosticsSchema = Schema.Array(studyPlanDiagnosticSchema);
const checkSpecsSchema = Schema.mutable(Schema.Array(studyCheckSpecSchema));
const nullableEnrichmentSchema = Schema.NullOr(studyLessonEnrichmentSchema);

const parseConfig = (value: string): StudyGoalConfig => decodeValue(studyGoalConfigSchema, JSON.parse(value));

const toStudyPlan = (row: typeof studyPlansTable.$inferSelect): StudyPlan => {
  const { diagnosticsJson, status, ...rest } = row;
  return {
    ...rest,
    status: decodeValue(studyPlanStatusSchema, status),
    diagnostics: parseJson(diagnosticsSchema, diagnosticsJson, []),
  };
};

const toStudyPlanNode = (row: typeof studyPlanNodesTable.$inferSelect): StudyPlanNode => {
  const { resourcesJson, kind, paper, syllabusRefsJson, prerequisitesJson, checkSpecsJson, enrichmentJson, ...rest } = row;
  return {
    ...rest,
    kind: decodeValue(studyNodeKindSchema, kind),
    resources: parseJson(jsonStringArraySchema, resourcesJson, []),
    paper: decodeValue(studyPaperSchema, paper),
    syllabusRefs: parseJson(jsonStringArraySchema, syllabusRefsJson, []),
    prerequisites: parseJson(jsonStringArraySchema, prerequisitesJson, []),
    checkSpecs: parseJson(checkSpecsSchema, checkSpecsJson, []),
    enrichment: parseJson(nullableEnrichmentSchema, enrichmentJson, null),
  };
};

const toStudySession = (row: typeof studySessionsTable.$inferSelect): StudySession => {
  const { status, ...rest } = row;
  return { ...rest, status: decodeValue(studySessionStatusSchema, status) };
};

const toStudyCheck = (row: typeof studyChecksTable.$inferSelect): StudyCheck => {
  const { kind, passed, gradedBy, ...rest } = row;
  return {
    ...rest,
    kind: decodeValue(studyCheckKindSchema, kind),
    passed: passed === null ? null : passed === 1,
    gradedBy: gradedBy === null ? null : decodeValue(studyGradedBySchema, gradedBy),
  };
};

const toStudyMastery = (row: typeof studyMasteryTable.$inferSelect): StudyMastery => {
  const { id: _id, ...rest } = row;
  return rest;
};

const upsertStudyGoalConfig = (input: { goalId: string; profileId: string; config: StudyGoalConfig }) =>
  Effect.gen(function* () {
    const now = new Date().toISOString();
    const configJson = encodeJson(studyGoalConfigSchema, input.config);
    yield* runWrite("upsertStudyGoalConfig", (db) =>
      db
        .insert(studyGoalConfigsTable)
        .values({
          goalId: input.goalId,
          profileId: input.profileId,
          targetAt: input.config.targetAt,
          dailyMinutes: input.config.dailyMinutes,
          timezone: input.config.timezone,
          configJson,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: studyGoalConfigsTable.goalId,
          set: {
            targetAt: input.config.targetAt,
            dailyMinutes: input.config.dailyMinutes,
            timezone: input.config.timezone,
            configJson,
            updatedAt: now,
          },
        })
    );
    return input.config;
  });

const getStudyGoalConfig = (goalId: string) =>
  runQueryFirstMap(
    "getStudyGoalConfig",
    (db) => db.select().from(studyGoalConfigsTable).where(eq(studyGoalConfigsTable.goalId, goalId)).limit(1),
    (row) => parseConfig(row.configJson)
  );

const createStudyPlan = (input: {
  plan: Omit<StudyPlan, "createdAt" | "activatedAt"> & {
    createdAt?: string;
    activatedAt?: string | null;
  };
  nodes: StudyPlanNode[];
}) =>
  runQuery("createStudyPlan", async (db) => {
    const { diagnostics, createdAt: inputCreatedAt, activatedAt = null, ...plan } = input.plan;
    const createdAt = inputCreatedAt ?? new Date().toISOString();
    const record = {
      ...plan,
      diagnosticsJson: encodeJson(diagnosticsSchema, diagnostics),
      createdAt,
      activatedAt,
    };
    await db.insert(studyPlansTable).values(record);
    if (input.nodes.length > 0) {
      await db.insert(studyPlanNodesTable).values(
        input.nodes.map(({ resources, syllabusRefs, prerequisites, checkSpecs, ...node }) => ({
          ...node,
          resourcesJson: encodeJson(jsonStringArraySchema, resources),
          syllabusRefsJson: encodeJson(jsonStringArraySchema, syllabusRefs),
          prerequisitesJson: encodeJson(jsonStringArraySchema, prerequisites),
          checkSpecsJson: encodeJson(checkSpecsSchema, checkSpecs),
          createdAt,
        }))
      );
    }
    return { plan: toStudyPlan(record), nodes: input.nodes };
  });

const getStudyPlan = (planId: string) =>
  runQuery("getStudyPlan", async (db) => {
    const row = await db
      .select()
      .from(studyPlansTable)
      .where(eq(studyPlansTable.id, planId))
      .limit(1)
      .then((rows) => rows[0] ?? null);
    if (!row) {
      return null;
    }
    const nodes = await db.select().from(studyPlanNodesTable).where(eq(studyPlanNodesTable.planId, planId)).orderBy(asc(studyPlanNodesTable.order));
    return { plan: toStudyPlan(row), nodes: nodes.map(toStudyPlanNode) };
  });

const getLatestStudyPlan = (input: { goalId: string; status?: StudyPlan["status"] }) =>
  Effect.gen(function* () {
    const row = yield* runQueryFirstMap(
      "getLatestStudyPlan",
      (db) =>
        db
          .select()
          .from(studyPlansTable)
          .where(and(eq(studyPlansTable.goalId, input.goalId), ...(input.status ? [eq(studyPlansTable.status, input.status)] : [])))
          .orderBy(desc(studyPlansTable.version))
          .limit(1),
      (row) => row
    );
    return row ? yield* getStudyPlan(row.id) : null;
  });

const activateStudyPlan = (input: { goalId: string; planId: string }) =>
  Effect.gen(function* () {
    const plan = yield* runQuery("activateStudyPlan", async (db) => {
      const plan = await db
        .select()
        .from(studyPlansTable)
        .where(eq(studyPlansTable.id, input.planId))
        .limit(1)
        .then((rows) => rows[0] ?? null);
      if (!plan || plan.goalId !== input.goalId) {
        return null;
      }
      const now = new Date().toISOString();
      await db
        .update(studyPlansTable)
        .set({ status: "superseded" })
        .where(and(eq(studyPlansTable.goalId, input.goalId), eq(studyPlansTable.status, "active")));
      await db.update(studyPlansTable).set({ status: "active", activatedAt: now }).where(eq(studyPlansTable.id, input.planId));
      await db.update(goalsTable).set({ planVersion: plan.version, updatedAt: now }).where(eq(goalsTable.id, input.goalId));
      return plan;
    });
    return plan ? yield* getStudyPlan(input.planId) : null;
  });

const updateStudyNodeEnrichment = (input: { enrichment: StudyLessonEnrichment; planNodeId: string }) =>
  runQueryFirstMap(
    "updateStudyNodeEnrichment",
    (db) =>
      db
        .update(studyPlanNodesTable)
        .set({ enrichmentJson: encodeJson(studyLessonEnrichmentSchema, input.enrichment) })
        .where(eq(studyPlanNodesTable.id, input.planNodeId))
        .returning(),
    toStudyPlanNode
  );

const createStudySessions = (inputs: Array<Omit<StudySession, "id" | "createdAt" | "updatedAt"> & { id?: string }>) =>
  runQueryMap(
    "createStudySessions",
    (db) => {
      if (inputs.length === 0) {
        return Promise.resolve([]);
      }
      const now = new Date().toISOString();
      return db
        .insert(studySessionsTable)
        .values(
          inputs.map((input) => ({
            ...input,
            id: input.id ?? crypto.randomUUID(),
            createdAt: now,
            updatedAt: now,
          }))
        )
        .returning();
    },
    toStudySession
  );

const getStudySession = (sessionId: string) =>
  runQueryFirstMap("getStudySession", (db) => db.select().from(studySessionsTable).where(eq(studySessionsTable.id, sessionId)).limit(1), toStudySession);

const listStudySessions = (goalId: string) =>
  runQueryMap(
    "listStudySessions",
    (db) => db.select().from(studySessionsTable).where(eq(studySessionsTable.goalId, goalId)).orderBy(asc(studySessionsTable.scheduledFor)),
    toStudySession
  );

const updateStudySession = (input: {
  sessionId: string;
  patch: Partial<Pick<StudySession, "status" | "startedAt" | "completedAt" | "actualMinutes" | "rescheduledFrom" | "notes" | "scheduledFor">>;
}) =>
  runQueryFirstMap(
    "updateStudySession",
    (db) => {
      const patch = Object.fromEntries(Object.entries(input.patch).filter(([, value]) => value !== undefined));
      return db
        .update(studySessionsTable)
        .set({ ...patch, updatedAt: new Date().toISOString() })
        .where(eq(studySessionsTable.id, input.sessionId))
        .returning();
    },
    toStudySession
  );

const createStudyCheck = (input: Omit<StudyCheck, "id" | "createdAt"> & { id?: string }) =>
  runQuery("createStudyCheck", (db) => {
    const { passed, ...rest } = input;
    return db
      .insert(studyChecksTable)
      .values({
        ...rest,
        id: input.id ?? crypto.randomUUID(),
        passed: passed === null ? null : passed ? 1 : 0,
        createdAt: new Date().toISOString(),
      })
      .returning()
      .then((rows) => rows[0]!);
  }).pipe(Effect.map(toStudyCheck));

const listStudyChecks = (goalId: string) =>
  runQueryMap(
    "listStudyChecks",
    (db) => db.select().from(studyChecksTable).where(eq(studyChecksTable.goalId, goalId)).orderBy(asc(studyChecksTable.createdAt)),
    toStudyCheck
  );

const upsertStudyMastery = (input: Omit<StudyMastery, "updatedAt">) =>
  Effect.gen(function* () {
    const updatedAt = new Date().toISOString();
    const record = { ...input, id: crypto.randomUUID(), updatedAt };
    yield* runWrite("upsertStudyMastery", (db) =>
      db
        .insert(studyMasteryTable)
        .values(record)
        .onConflictDoUpdate({
          target: [studyMasteryTable.goalId, studyMasteryTable.planNodeId],
          set: {
            score: record.score,
            confidence: record.confidence,
            attempts: record.attempts,
            lastScore: record.lastScore,
            lastAssessedAt: record.lastAssessedAt,
            nextReviewAt: record.nextReviewAt,
            updatedAt,
          },
        })
    );
    return toStudyMastery(record);
  });

const listStudyMastery = (goalId: string) =>
  runQueryMap("listStudyMastery", (db) => db.select().from(studyMasteryTable).where(eq(studyMasteryTable.goalId, goalId)), toStudyMastery);

export {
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
};
