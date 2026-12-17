import {
  autonomyModeSchema,
  type Commitment,
  type CommitmentUpdate,
  commitmentKindSchema,
  commitmentOwnerSchema,
  commitmentStatusSchema,
  type Goal,
  type GoalUpdate,
  goalConstraintSchema,
  goalHorizonSchema,
  goalStatusSchema,
  successCriterionSchema,
} from "@neobuni/contracts";
import { and, desc, eq } from "drizzle-orm";
import { Schema } from "effect";

import { firstById, insertOne, many, updateWhere } from "../repo-helpers";
import { commitmentsTable, goalsTable } from "../schema";
import { decodeValue, encodeJson, jsonStringArraySchema, parseJson } from "../schema-codec";

const successCriteriaSchema = Schema.Array(successCriterionSchema);
const goalConstraintsSchema = Schema.Array(goalConstraintSchema);

const toGoal = (row: typeof goalsTable.$inferSelect): Goal => {
  const { status, horizon, successCriteriaJson, constraintsJson, autonomyMode, ...rest } = row;
  return {
    ...rest,
    status: decodeValue(goalStatusSchema, status),
    horizon: decodeValue(goalHorizonSchema, horizon),
    successCriteria: parseJson(successCriteriaSchema, successCriteriaJson, []),
    constraints: parseJson(goalConstraintsSchema, constraintsJson, []),
    autonomyMode: decodeValue(autonomyModeSchema, autonomyMode),
  };
};

const toCommitment = (row: typeof commitmentsTable.$inferSelect): Commitment => {
  const { kind, status, owner, evidenceIdsJson, ...rest } = row;
  return {
    ...rest,
    kind: decodeValue(commitmentKindSchema, kind),
    status: decodeValue(commitmentStatusSchema, status),
    owner: decodeValue(commitmentOwnerSchema, owner),
    evidenceIds: parseJson(jsonStringArraySchema, evidenceIdsJson, []),
  };
};

const createGoal = (input: Omit<Goal, "id" | "createdAt" | "updatedAt"> & { id?: string; createdAt?: string; updatedAt?: string }) => {
  const now = new Date().toISOString();
  const { successCriteria, constraints, ...rest } = input;
  return insertOne(
    "createGoal",
    goalsTable,
    {
      ...rest,
      id: rest.id ?? crypto.randomUUID(),
      successCriteriaJson: encodeJson(successCriteriaSchema, successCriteria),
      constraintsJson: encodeJson(goalConstraintsSchema, constraints),
      createdAt: rest.createdAt ?? now,
      updatedAt: rest.updatedAt ?? now,
    },
    toGoal
  );
};

const listGoals = (profileId: string, status?: Goal["status"]) =>
  many(
    "listGoals",
    (db) =>
      db
        .select()
        .from(goalsTable)
        .where(and(eq(goalsTable.profileId, profileId), ...(status ? [eq(goalsTable.status, status)] : [])))
        .orderBy(desc(goalsTable.updatedAt)),
    toGoal
  );

const getGoal = (goalId: string) => firstById("getGoal", goalsTable, goalId, toGoal);

const updateGoal = (input: { profileId: string; goalId: string; patch: GoalUpdate; updatedAt?: string }) => {
  const p = input.patch;
  return updateWhere(
    "updateGoal",
    goalsTable,
    {
      ...(p.title === undefined ? {} : { title: p.title }),
      ...(p.desiredOutcome === undefined ? {} : { desiredOutcome: p.desiredOutcome }),
      ...(p.status === undefined ? {} : { status: p.status }),
      ...(p.horizon === undefined ? {} : { horizon: p.horizon }),
      ...(p.successCriteria === undefined ? {} : { successCriteriaJson: encodeJson(successCriteriaSchema, p.successCriteria) }),
      ...(p.constraints === undefined ? {} : { constraintsJson: encodeJson(goalConstraintsSchema, p.constraints) }),
      ...(p.autonomyMode === undefined ? {} : { autonomyMode: p.autonomyMode }),
      ...(p.planVersion === undefined ? {} : { planVersion: p.planVersion }),
      ...(p.nextReviewAt === undefined ? {} : { nextReviewAt: p.nextReviewAt }),
      updatedAt: input.updatedAt ?? new Date().toISOString(),
    },
    and(eq(goalsTable.id, input.goalId), eq(goalsTable.profileId, input.profileId)),
    toGoal
  );
};

const createCommitment = (input: Omit<Commitment, "id" | "createdAt" | "updatedAt"> & { id?: string; createdAt?: string; updatedAt?: string }) => {
  const now = new Date().toISOString();
  const { evidenceIds, ...rest } = input;
  return insertOne(
    "createCommitment",
    commitmentsTable,
    {
      ...rest,
      id: rest.id ?? crypto.randomUUID(),
      evidenceIdsJson: encodeJson(jsonStringArraySchema, evidenceIds),
      createdAt: rest.createdAt ?? now,
      updatedAt: rest.updatedAt ?? now,
    },
    toCommitment
  );
};

const listCommitments = (profileId: string, goalId?: string) =>
  many(
    "listCommitments",
    (db) =>
      db
        .select()
        .from(commitmentsTable)
        .where(and(eq(commitmentsTable.profileId, profileId), ...(goalId ? [eq(commitmentsTable.goalId, goalId)] : [])))
        .orderBy(desc(commitmentsTable.updatedAt)),
    toCommitment
  );

const updateCommitmentStatus = (input: {
  profileId: string;
  commitmentId: string;
  expectedStatus: Commitment["status"];
  nextStatus: Commitment["status"];
  updatedAt?: string;
}) =>
  updateWhere(
    "updateCommitmentStatus",
    commitmentsTable,
    { status: input.nextStatus, updatedAt: input.updatedAt ?? new Date().toISOString() },
    and(eq(commitmentsTable.id, input.commitmentId), eq(commitmentsTable.profileId, input.profileId), eq(commitmentsTable.status, input.expectedStatus)),
    toCommitment
  );

const updateCommitment = (input: { profileId: string; goalId: string; commitmentId: string; patch: CommitmentUpdate; updatedAt?: string }) => {
  const p = input.patch;
  return updateWhere(
    "updateCommitment",
    commitmentsTable,
    {
      ...(p.status === undefined ? {} : { status: p.status }),
      ...(p.title === undefined ? {} : { title: p.title }),
      ...(p.dueAt === undefined ? {} : { dueAt: p.dueAt }),
      ...(p.evidenceIds === undefined ? {} : { evidenceIdsJson: encodeJson(jsonStringArraySchema, p.evidenceIds) }),
      updatedAt: input.updatedAt ?? new Date().toISOString(),
    },
    and(eq(commitmentsTable.id, input.commitmentId), eq(commitmentsTable.profileId, input.profileId), eq(commitmentsTable.goalId, input.goalId)),
    toCommitment
  );
};

export { createCommitment, createGoal, getGoal, listCommitments, listGoals, updateCommitment, updateCommitmentStatus, updateGoal };
