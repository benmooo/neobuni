import {
  actionReversibilitySchema,
  authorityLevelSchema,
  type Decision,
  type DecisionCandidate,
  type DecisionFeedback,
  decisionFeedbackKindSchema,
  decisionKindSchema,
  decisionRouteSchema,
} from "@neobuni/contracts";
import { asc, desc, eq } from "drizzle-orm";
import { Effect } from "effect";

import { runQuery, runQueryMap, runWrite } from "../repo-helpers";
import { decisionCandidatesTable, decisionFeedbackTable, decisionsTable } from "../schema";
import { decodeValue, encodeJson, jsonStringArraySchema, parseJson } from "../schema-codec";

const toDecision = (row: typeof decisionsTable.$inferSelect): Decision => {
  const { kind, route: rawRoute, permitted, policyVersion, policyReasonsJson, ...rest } = row;
  const route = decodeValue(decisionRouteSchema, rawRoute);
  return {
    ...rest,
    kind: decodeValue(decisionKindSchema, kind),
    route,
    policyResult: {
      permitted: permitted === 1,
      route,
      reasons: parseJson(jsonStringArraySchema, policyReasonsJson, []),
      policyVersion,
    },
  };
};

const recordDecisionTrace = (input: {
  decision: Omit<Decision, "id" | "createdAt"> & {
    id?: string;
    createdAt?: string;
  };
  candidates: DecisionCandidate[];
}) =>
  Effect.gen(function* () {
    const createdAt = input.decision.createdAt ?? new Date().toISOString();
    const decisionId = input.decision.id ?? crypto.randomUUID();
    yield* runWrite("recordDecisionTrace", (db) =>
      db.insert(decisionsTable).values({
        id: decisionId,
        profileId: input.decision.profileId,
        goalId: input.decision.goalId,
        kind: input.decision.kind,
        trigger: input.decision.trigger,
        stateFingerprint: input.decision.stateFingerprint,
        route: input.decision.route,
        permitted: input.decision.policyResult.permitted ? 1 : 0,
        policyVersion: input.decision.policyResult.policyVersion,
        policyReasonsJson: encodeJson(jsonStringArraySchema, input.decision.policyResult.reasons),
        createdAt,
      })
    );
    if (input.candidates.length > 0) {
      yield* runWrite("recordDecisionTrace", (db) =>
        db.insert(decisionCandidatesTable).values(
          input.candidates.map((candidate) => ({
            id: candidate.id,
            decisionId,
            kind: candidate.kind,
            title: candidate.title,
            rationale: candidate.rationale,
            reversibility: candidate.reversibility,
            authority: candidate.authority,
            eligible: candidate.eligible ? 1 : 0,
            createdAt,
          }))
        )
      );
    }
    return { ...input.decision, id: decisionId, createdAt };
  });

const recordDecisionFeedback = (
  input: Omit<DecisionFeedback, "id" | "createdAt"> & {
    id?: string;
    createdAt?: string;
  }
) =>
  Effect.gen(function* () {
    const feedback = {
      id: input.id ?? crypto.randomUUID(),
      decisionId: input.decisionId,
      profileId: input.profileId,
      kind: input.kind,
      candidateId: input.candidateId,
      note: input.note,
      createdAt: input.createdAt ?? new Date().toISOString(),
    };
    yield* runWrite("recordDecisionFeedback", (db) => db.insert(decisionFeedbackTable).values(feedback));
    return feedback;
  });

const getDecisionTrace = (decisionId: string) =>
  Effect.gen(function* () {
    const decision = yield* runQuery("getDecisionTrace", (db) =>
      db
        .select()
        .from(decisionsTable)
        .where(eq(decisionsTable.id, decisionId))
        .limit(1)
        .then((rows) => rows[0] ?? null)
    );
    if (!decision) {
      return null;
    }
    const [candidates, feedback] = yield* Effect.all(
      [
        runQuery("getDecisionTrace", (db) =>
          db.select().from(decisionCandidatesTable).where(eq(decisionCandidatesTable.decisionId, decisionId)).orderBy(asc(decisionCandidatesTable.createdAt))
        ),
        runQuery("getDecisionTrace", (db) =>
          db.select().from(decisionFeedbackTable).where(eq(decisionFeedbackTable.decisionId, decisionId)).orderBy(asc(decisionFeedbackTable.createdAt))
        ),
      ],
      { concurrency: "unbounded" }
    );
    return {
      decision: toDecision(decision),
      candidates: candidates.map((candidate) => ({
        id: candidate.id,
        kind: candidate.kind,
        title: candidate.title,
        rationale: candidate.rationale,
        reversibility: decodeValue(actionReversibilitySchema, candidate.reversibility),
        authority: decodeValue(authorityLevelSchema, candidate.authority),
        eligible: candidate.eligible === 1,
      })),
      feedback: feedback.map((item) => ({
        id: item.id,
        decisionId: item.decisionId,
        profileId: item.profileId,
        kind: decodeValue(decisionFeedbackKindSchema, item.kind),
        candidateId: item.candidateId,
        note: item.note,
        createdAt: item.createdAt,
      })),
    };
  });

const listDecisionTracesByProfile = (profileId: string) =>
  Effect.gen(function* () {
    const decisions = yield* runQuery("listDecisionTracesByProfile", (db) =>
      db.select({ id: decisionsTable.id }).from(decisionsTable).where(eq(decisionsTable.profileId, profileId))
    );
    const traces = yield* Effect.all(
      decisions.map(({ id }) => getDecisionTrace(id)),
      { concurrency: "unbounded" }
    );
    return traces.filter((trace): trace is NonNullable<typeof trace> => trace !== null);
  });

const listDecisionTracesByGoal = (profileId: string, goalId: string) =>
  runQueryMap(
    "listDecisionTracesByGoal",
    (db) => db.select().from(decisionsTable).where(eq(decisionsTable.goalId, goalId)).orderBy(desc(decisionsTable.createdAt)),
    (row) => row
  ).pipe(Effect.map((rows) => rows.filter((row) => row.profileId === profileId).map(toDecision)));

export { getDecisionTrace, listDecisionTracesByGoal, listDecisionTracesByProfile, recordDecisionFeedback, recordDecisionTrace };
