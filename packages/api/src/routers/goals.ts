import {
  actionAuthorizationCreateSchema,
  actionProposalCreateSchema,
  array,
  boundedString,
  commitmentKindSchema,
  commitmentOwnerSchema,
  commitmentStatusSchema,
  commitmentUpdateSchema,
  decisionFeedbackCreateSchema,
  goalCreateSchema,
  goalParamSchema,
  goalUpdateSchema,
  isoDateTimeSchema,
  nullable,
  Schema,
  standardSchema,
  trimmedString,
} from "@neobuni/contracts";
import {
  appendEvent,
  cancelActionRun,
  confirmActionRunReceipt,
  createActionAuthorization,
  createActionProposal,
  createCommitment,
  createGoal,
  getActionProposal,
  getActionRun,
  getDecisionTrace,
  getGoal,
  listCommitments,
  listDecisionTracesByGoal,
  listGoals,
  recordDecisionFeedback,
  updateActionProposalStatus,
  updateCommitment,
  updateGoal,
} from "@neobuni/db";
import { Effect } from "effect";

import { conflict, notFound, procedure, procedureWithInput, requireOwned, routesFor, unprocessable } from "./shared";

const goalsRoute = routesFor(["Goals"]);
const decisionsRoute = routesFor(["Decisions"]);
const proposalsRoute = routesFor(["Action Proposals"]);
const runsRoute = routesFor(["Action Runs"]);

const commitmentParamSchema = standardSchema(Schema.Struct({ ...goalParamSchema.fields, commitmentId: boundedString({ min: 1 }) }));
const decisionParamSchema = standardSchema(Schema.Struct({ ...goalParamSchema.fields, decisionId: boundedString({ min: 1 }) }));
const decisionIdSchema = standardSchema(Schema.Struct({ decisionId: boundedString({ min: 1 }) }));
const proposalIdSchema = standardSchema(Schema.Struct({ proposalId: boundedString({ min: 1 }) }));
const actionRunIdSchema = standardSchema(Schema.Struct({ actionRunId: boundedString({ min: 1 }) }));
const commitmentCreateSchema = standardSchema(
  Schema.Struct({
    kind: commitmentKindSchema,
    status: commitmentStatusSchema,
    owner: commitmentOwnerSchema,
    title: trimmedString({ min: 1, max: 1000 }),
    dueAt: nullable(isoDateTimeSchema),
    evidenceIds: array(boundedString({ min: 1 }), { max: 64 }),
  })
);
const hasUpdateField = (ignoredKeys: string[], message: string) => (value: object) =>
  Object.keys(value).some((key) => !ignoredKeys.includes(key)) ? undefined : message;

const goalUpdateInput = standardSchema(
  Schema.Struct({ ...goalParamSchema.fields, ...goalUpdateSchema.fields }).check(
    Schema.makeFilter(hasUpdateField(["goalId"], "At least one goal field is required"))
  )
);
const commitmentCreateInput = standardSchema(Schema.Struct({ ...goalParamSchema.fields, ...commitmentCreateSchema.fields }));
const commitmentUpdateInput = standardSchema(
  Schema.Struct({ ...commitmentParamSchema.fields, ...commitmentUpdateSchema.fields }).check(
    Schema.makeFilter(hasUpdateField(["goalId", "commitmentId"], "At least one commitment field is required"))
  )
);
const decisionFeedbackInput = standardSchema(Schema.Struct({ ...decisionIdSchema.fields, ...decisionFeedbackCreateSchema.fields }));
const actionProposalInput = standardSchema(Schema.Struct({ ...decisionIdSchema.fields, ...actionProposalCreateSchema.fields }));
const actionAuthorizationInput = standardSchema(Schema.Struct({ ...proposalIdSchema.fields, ...actionAuthorizationCreateSchema.fields }));

const requireGoal = (profileId: string, goalId: string) => requireOwned(getGoal(goalId), profileId, "goal", goalId, "Goal not found");

const requireDecisionTrace = (profileId: string, decisionId: string) =>
  Effect.flatMap(getDecisionTrace(decisionId), (trace) =>
    trace && trace.decision.profileId === profileId ? Effect.succeed(trace) : Effect.fail(notFound("decision", decisionId, "Decision not found"))
  );

export const goalsRouter = {
  list: procedure(
    "goals.list",
    goalsRoute("GET", "/goals", "List goals", "Return every goal owned by the current profile with its status, horizon, and review date."),
    (context) => listGoals(context.profileId)
  ),
  create: procedureWithInput(
    "goals.create",
    goalsRoute(
      "POST",
      "/goals",
      "Create a goal",
      "Create a goal with success criteria, constraints, horizon, and autonomy mode, then record a creation event."
    ),
    goalCreateSchema,
    (input, context) =>
      createGoal({
        profileId: context.profileId,
        title: input.title,
        desiredOutcome: input.desiredOutcome,
        status: input.status ?? "draft",
        horizon: input.horizon ?? "project",
        successCriteria: input.successCriteria ? [...input.successCriteria] : [],
        constraints: input.constraints ? [...input.constraints] : [],
        autonomyMode: input.autonomyMode ?? "collaborate",
        planVersion: input.planVersion ?? 0,
        nextReviewAt: input.nextReviewAt ?? null,
      }).pipe(Effect.tap((goal) => appendEvent(context.profileId, "goal.created", { goalId: goal.id })))
  ),
  get: procedureWithInput(
    "goals.get",
    goalsRoute("GET", "/goals/{goalId}", "Get a goal", "Return one goal with its commitments and decision traces."),
    goalParamSchema,
    (input, context) =>
      requireGoal(context.profileId, input.goalId).pipe(
        Effect.flatMap((goal) =>
          Effect.all([listCommitments(context.profileId, goal.id), listDecisionTracesByGoal(context.profileId, goal.id)], { concurrency: "unbounded" }).pipe(
            Effect.map(([commitments, decisions]) => ({ goal, commitments, decisions }))
          )
        )
      )
  ),
  update: procedureWithInput(
    "goals.update",
    goalsRoute(
      "PATCH",
      "/goals/{goalId}",
      "Update a goal",
      "Patch goal fields such as status, horizon, success criteria, or next review date, then record the changed fields."
    ),
    goalUpdateInput,
    (input, context) => {
      const { goalId, successCriteria, constraints, ...rest } = input;
      const changedFields = Object.keys(input).filter((key) => key !== "goalId");
      const patch = {
        ...rest,
        ...(successCriteria ? { successCriteria: [...successCriteria] } : {}),
        ...(constraints ? { constraints: [...constraints] } : {}),
      };
      return updateGoal({ profileId: context.profileId, goalId, patch }).pipe(
        Effect.flatMap((goal) => (goal ? Effect.succeed(goal) : Effect.fail(notFound("goal", goalId, "Goal not found")))),
        Effect.tap(() => appendEvent(context.profileId, "goal.updated", { goalId, changedFields }))
      );
    }
  ),
  commitments: {
    create: procedureWithInput(
      "goals.commitments.create",
      goalsRoute(
        "POST",
        "/goals/{goalId}/commitments",
        "Create a commitment",
        "Attach a task, promise, deadline, decision, or dependency commitment to a goal."
      ),
      commitmentCreateInput,
      (input, context) => {
        const { goalId, ...payload } = input;
        return requireGoal(context.profileId, goalId).pipe(
          Effect.flatMap(() => createCommitment({ ...payload, evidenceIds: [...payload.evidenceIds], profileId: context.profileId, goalId })),
          Effect.tap((commitment) => appendEvent(context.profileId, "goal.commitment_created", { goalId, commitmentId: commitment.id }))
        );
      }
    ),
    update: procedureWithInput(
      "goals.commitments.update",
      goalsRoute(
        "PATCH",
        "/goals/{goalId}/commitments/{commitmentId}",
        "Update a commitment",
        "Patch a commitment's title, status, owner, due date, or evidence references."
      ),
      commitmentUpdateInput,
      (input, context) => {
        const { goalId, commitmentId, evidenceIds, ...rest } = input;
        const changedFields = Object.keys(input).filter((key) => key !== "goalId" && key !== "commitmentId");
        const patch = { ...rest, ...(evidenceIds ? { evidenceIds: [...evidenceIds] } : {}) };
        return requireGoal(context.profileId, goalId).pipe(
          Effect.flatMap(() => updateCommitment({ profileId: context.profileId, goalId, commitmentId, patch })),
          Effect.flatMap((commitment) => (commitment ? Effect.succeed(commitment) : Effect.fail(notFound("commitment", commitmentId, "Commitment not found")))),
          Effect.tap(() => appendEvent(context.profileId, "goal.commitment_updated", { goalId, commitmentId, changedFields }))
        );
      }
    ),
  },
  decisions: {
    get: procedureWithInput(
      "goals.decisions.get",
      decisionsRoute(
        "GET",
        "/goals/{goalId}/decisions/{decisionId}",
        "Get a decision trace",
        "Return one decision trace inside a goal, including its candidates and policy result."
      ),
      decisionParamSchema,
      (input, context) =>
        requireDecisionTrace(context.profileId, input.decisionId).pipe(
          Effect.flatMap((trace) =>
            trace.decision.goalId === input.goalId ? Effect.succeed(trace) : Effect.fail(notFound("decision", input.decisionId, "Decision not found"))
          )
        )
    ),
    feedback: procedureWithInput(
      "goals.decisions.feedback",
      decisionsRoute(
        "POST",
        "/decisions/{decisionId}/feedback",
        "Record decision feedback",
        "Record user feedback on a decision, optionally pinned to one of its candidates."
      ),
      decisionFeedbackInput,
      (input, context) =>
        requireDecisionTrace(context.profileId, input.decisionId).pipe(
          Effect.flatMap((trace) =>
            Effect.gen(function* () {
              if (input.candidateId && !trace.candidates.some((candidate) => candidate.id === input.candidateId)) {
                return yield* unprocessable("Candidate not found");
              }
              const feedback = yield* recordDecisionFeedback({
                decisionId: input.decisionId,
                profileId: context.profileId,
                kind: input.kind,
                candidateId: input.candidateId ?? null,
                note: input.note ?? null,
              });
              yield* appendEvent(context.profileId, "goal.decision_feedback_recorded", {
                decisionId: input.decisionId,
                feedbackId: feedback.id,
                kind: feedback.kind,
              });
              return feedback;
            })
          )
        )
    ),
  },
  actionProposals: {
    get: procedureWithInput(
      "goals.actionProposals.get",
      proposalsRoute(
        "GET",
        "/action-proposals/{proposalId}",
        "Get an action proposal",
        "Return one action proposal with its kind, reversibility, required authority, and proposed input."
      ),
      proposalIdSchema,
      (input, context) => requireOwned(getActionProposal(input.proposalId), context.profileId, "action_proposal", input.proposalId, "Proposal not found")
    ),
    create: procedureWithInput(
      "goals.actionProposals.create",
      proposalsRoute(
        "POST",
        "/action-proposals",
        "Create an action proposal",
        "Create a proposal for an eligible decision candidate and record a creation event. The decision is passed in the body."
      ),
      actionProposalInput,
      (input, context) =>
        requireDecisionTrace(context.profileId, input.decisionId).pipe(
          Effect.flatMap((trace) =>
            Effect.gen(function* () {
              const candidate = trace.candidates.find((item) => item.id === input.candidateId);
              if (!candidate?.eligible) {
                return yield* unprocessable("Eligible candidate not found");
              }
              const proposal = yield* createActionProposal({
                profileId: context.profileId,
                goalId: trace.decision.goalId,
                decisionId: input.decisionId,
                candidateId: candidate.id,
                kind: candidate.kind,
                title: candidate.title,
                expectedOutcome: input.expectedOutcome,
                reversibility: candidate.reversibility,
                requiredAuthority: candidate.authority,
                input: input.input,
                status: "proposed",
              });
              yield* appendEvent(context.profileId, "goal.action_proposal_created", { decisionId: input.decisionId, proposalId: proposal.id });
              return proposal;
            })
          )
        )
    ),
    authorize: procedureWithInput(
      "goals.actionProposals.authorize",
      proposalsRoute(
        "POST",
        "/action-proposals/{proposalId}/authorize",
        "Authorize an action proposal",
        "Grant execution or notify-mode authorization for a proposal. Denials are expressed by not granting anything."
      ),
      actionAuthorizationInput,
      (input, context) =>
        requireOwned(getActionProposal(input.proposalId), context.profileId, "action_proposal", input.proposalId, "Proposal not found").pipe(
          Effect.flatMap((proposal) =>
            Effect.gen(function* () {
              if (input.mode === "deny") {
                return yield* unprocessable("Denial is represented by not granting authorization");
              }
              if (input.mode === "execute" && proposal.reversibility !== "reversible" && proposal.kind !== "telegram_message") {
                return yield* unprocessable("Only reversible proposals may receive execution authorization");
              }
              const authorization = yield* createActionAuthorization({
                proposalId: input.proposalId,
                profileId: context.profileId,
                mode: input.mode,
                grantedBy: "user",
                constraints: input.constraints,
                expiresAt: input.expiresAt ?? null,
              });
              if (authorization.mode === "execute") {
                yield* updateActionProposalStatus(input.proposalId, "authorized");
              }
              yield* appendEvent(context.profileId, "goal.action_authorization_recorded", {
                proposalId: input.proposalId,
                authorizationId: authorization.id,
                mode: authorization.mode,
              });
              return authorization;
            })
          )
        )
    ),
  },
  actionRuns: {
    get: procedureWithInput(
      "goals.actionRuns.get",
      runsRoute("GET", "/action-runs/{actionRunId}", "Get an action run", "Return one action run with its status, authorization, and receipt."),
      actionRunIdSchema,
      (input, context) => requireOwned(getActionRun(input.actionRunId), context.profileId, "action_run", input.actionRunId, "Action run not found")
    ),
    cancel: procedureWithInput(
      "goals.actionRuns.cancel",
      runsRoute(
        "POST",
        "/action-runs/{actionRunId}/cancel",
        "Cancel an action run",
        "Cancel an action run that has not reached a terminal status and record a cancellation event."
      ),
      actionRunIdSchema,
      (input, context) =>
        requireOwned(getActionRun(input.actionRunId), context.profileId, "action_run", input.actionRunId, "Action run not found").pipe(
          Effect.flatMap((current) => cancelActionRun(current.id)),
          Effect.flatMap((actionRun) => (actionRun ? Effect.succeed(actionRun) : Effect.fail(conflict("action_run", "Action run can no longer be cancelled")))),
          Effect.tap((actionRun) => appendEvent(context.profileId, "action_run.cancelled", { actionRunId: actionRun.id, proposalId: actionRun.proposalId }))
        )
    ),
    confirmReceipt: procedureWithInput(
      "goals.actionRuns.confirmReceipt",
      runsRoute(
        "POST",
        "/action-runs/{actionRunId}/confirm-receipt",
        "Confirm an action run receipt",
        "Confirm the external receipt of an action run, then record the receipt kind in the event log."
      ),
      actionRunIdSchema,
      (input, context) =>
        requireOwned(getActionRun(input.actionRunId), context.profileId, "action_run", input.actionRunId, "Action run not found").pipe(
          Effect.flatMap((current) => confirmActionRunReceipt(current.id)),
          Effect.flatMap((actionRun) =>
            actionRun ? Effect.succeed(actionRun) : Effect.fail(conflict("action_run", "Action run has no externally confirmable receipt"))
          ),
          Effect.tap((actionRun) =>
            appendEvent(context.profileId, "action_run.receipt_confirmed", {
              actionRunId: actionRun.id,
              proposalId: actionRun.proposalId,
              receiptKind: actionRun.receipt?.kind ?? null,
            })
          )
        )
    ),
  },
};
