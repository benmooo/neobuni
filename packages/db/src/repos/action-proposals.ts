import {
  type ActionAuthorization,
  type ActionProposal,
  actionAuthorizationGrantorSchema,
  actionAuthorizationModeSchema,
  actionProposalStatusSchema,
  actionReversibilitySchema,
  authorityLevelSchema,
} from "@neobuni/contracts";
import { and, asc, desc, eq } from "drizzle-orm";
import { Effect } from "effect";

import { runQueryFirstMap, runQueryMap, runWrite } from "../repo-helpers";
import { actionAuthorizationsTable, actionProposalsTable } from "../schema";
import { decodeValue, encodeJson, jsonRecordSchema, parseJson } from "../schema-codec";

const toProposal = (row: typeof actionProposalsTable.$inferSelect): ActionProposal => {
  const { inputJson, reversibility, requiredAuthority, status, ...rest } = row;
  return {
    ...rest,
    reversibility: decodeValue(actionReversibilitySchema, reversibility),
    requiredAuthority: decodeValue(authorityLevelSchema, requiredAuthority),
    input: parseJson(jsonRecordSchema, inputJson, {}),
    status: decodeValue(actionProposalStatusSchema, status),
  };
};

const toAuthorization = (row: typeof actionAuthorizationsTable.$inferSelect): ActionAuthorization => {
  const { constraintsJson, mode, grantedBy, ...rest } = row;
  return {
    ...rest,
    mode: decodeValue(actionAuthorizationModeSchema, mode),
    grantedBy: decodeValue(actionAuthorizationGrantorSchema, grantedBy),
    constraints: parseJson(jsonRecordSchema, constraintsJson, {}),
  };
};

const createActionProposal = (
  input: Omit<ActionProposal, "id" | "createdAt" | "updatedAt"> & {
    id?: string;
    createdAt?: string;
    updatedAt?: string;
  }
) =>
  Effect.gen(function* () {
    const now = new Date().toISOString();
    const record = {
      id: input.id ?? crypto.randomUUID(),
      profileId: input.profileId,
      goalId: input.goalId,
      decisionId: input.decisionId,
      candidateId: input.candidateId,
      kind: input.kind,
      title: input.title,
      expectedOutcome: input.expectedOutcome,
      reversibility: input.reversibility,
      requiredAuthority: input.requiredAuthority,
      inputJson: encodeJson(jsonRecordSchema, input.input),
      status: input.status,
      createdAt: input.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
    };
    yield* runWrite("createActionProposal", (db) => db.insert(actionProposalsTable).values(record));
    return toProposal(record);
  });

const getActionProposal = (proposalId: string) =>
  runQueryFirstMap("getActionProposal", (db) => db.select().from(actionProposalsTable).where(eq(actionProposalsTable.id, proposalId)).limit(1), toProposal);

const updateActionProposalStatus = (proposalId: string, status: ActionProposal["status"], updatedAt = new Date().toISOString()) =>
  runQueryFirstMap(
    "updateActionProposalStatus",
    (db) => db.update(actionProposalsTable).set({ status, updatedAt }).where(eq(actionProposalsTable.id, proposalId)).returning(),
    toProposal
  );

const listActionProposalsByDecision = (profileId: string, decisionId: string) =>
  runQueryMap(
    "listActionProposalsByDecision",
    (db) =>
      db
        .select()
        .from(actionProposalsTable)
        .where(and(eq(actionProposalsTable.profileId, profileId), eq(actionProposalsTable.decisionId, decisionId)))
        .orderBy(desc(actionProposalsTable.createdAt)),
    toProposal
  );

const createActionAuthorization = (
  input: Omit<ActionAuthorization, "id" | "createdAt" | "revokedAt"> & {
    id?: string;
    createdAt?: string;
  }
) =>
  Effect.gen(function* () {
    const record = {
      id: input.id ?? crypto.randomUUID(),
      proposalId: input.proposalId,
      profileId: input.profileId,
      mode: input.mode,
      grantedBy: input.grantedBy,
      constraintsJson: encodeJson(jsonRecordSchema, input.constraints),
      expiresAt: input.expiresAt,
      revokedAt: null,
      createdAt: input.createdAt ?? new Date().toISOString(),
    };
    yield* runWrite("createActionAuthorization", (db) => db.insert(actionAuthorizationsTable).values(record));
    return toAuthorization(record);
  });

const listActionAuthorizationsByProposal = (profileId: string, proposalId: string) =>
  runQueryMap(
    "listActionAuthorizationsByProposal",
    (db) =>
      db
        .select()
        .from(actionAuthorizationsTable)
        .where(and(eq(actionAuthorizationsTable.profileId, profileId), eq(actionAuthorizationsTable.proposalId, proposalId)))
        .orderBy(asc(actionAuthorizationsTable.createdAt)),
    toAuthorization
  );

const getActionAuthorization = (authorizationId: string) =>
  runQueryFirstMap(
    "getActionAuthorization",
    (db) => db.select().from(actionAuthorizationsTable).where(eq(actionAuthorizationsTable.id, authorizationId)).limit(1),
    toAuthorization
  );

const revokeActionAuthorization = (profileId: string, authorizationId: string, revokedAt = new Date().toISOString()) =>
  runQueryFirstMap(
    "revokeActionAuthorization",
    (db) =>
      db
        .update(actionAuthorizationsTable)
        .set({ revokedAt })
        .where(and(eq(actionAuthorizationsTable.id, authorizationId), eq(actionAuthorizationsTable.profileId, profileId)))
        .returning(),
    toAuthorization
  );

export {
  createActionAuthorization,
  createActionProposal,
  getActionAuthorization,
  getActionProposal,
  listActionAuthorizationsByProposal,
  listActionProposalsByDecision,
  revokeActionAuthorization,
  updateActionProposalStatus,
};
