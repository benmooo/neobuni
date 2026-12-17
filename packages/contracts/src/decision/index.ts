import { Effect, Schema } from "effect";
import { idSchema, isoDateTimeSchema } from "../platform/common/base";

const shortCodeSchema = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(128));
const boundedTitleSchema = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(1000));
const mediumTextSchema = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(2000));
const longTextSchema = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(4000));
const nonEmptyTrimmedSchema = Schema.Trim.check(Schema.isMinLength(1));
const jsonRecordSchema = Schema.Record(Schema.String, Schema.Unknown);
const nonNegativeIntSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const positiveIntSchema = Schema.Int.check(Schema.isGreaterThan(0));

const goalStatusSchema = Schema.Literals(["draft", "active", "blocked", "paused", "completed", "abandoned"]);
const goalHorizonSchema = Schema.Literals(["today", "week", "project", "ongoing"]);
const autonomyModeSchema = Schema.Literals(["observe", "collaborate", "execute_reversible", "delegate"]);
const commitmentKindSchema = Schema.Literals(["task", "promise", "deadline", "decision", "dependency"]);
const commitmentStatusSchema = Schema.Literals(["open", "blocked", "done", "cancelled"]);
const commitmentOwnerSchema = Schema.Literals(["user", "buni", "external"]);
const decisionKindSchema = Schema.Literals(["memory_retrieval", "initiative", "next_action", "planning_escalation"]);
const decisionRouteSchema = Schema.Literals(["deny", "stay_silent", "suggest", "request_confirmation", "execute", "use_system_two"]);
const decisionFeedbackKindSchema = Schema.Literals(["accepted", "dismissed", "deferred"]);
const actionProposalStatusSchema = Schema.Literals(["proposed", "authorized", "cancelled", "completed"]);
const actionAuthorizationModeSchema = Schema.Literals(["deny", "suggest", "request_confirmation", "execute"]);
const actionAuthorizationGrantorSchema = Schema.Literals(["user", "policy"]);
const actionRunStatusSchema = Schema.Literals(["queued", "claimed", "running", "succeeded", "failed", "cancelled"]);
const actionReceiptStatusSchema = Schema.Literals(["pending", "local_confirmed", "external_unconfirmed", "external_confirmed", "reconciliation_required"]);
const actionReversibilitySchema = Schema.Literals(["reversible", "partially_reversible", "irreversible"]);
const authorityLevelSchema = Schema.Literals(["none", "suggest", "confirmation", "scoped_execution"]);

const actionRunCheckpointSchema = Schema.Struct({
  phase: shortCodeSchema,
  recordedAt: isoDateTimeSchema,
  data: jsonRecordSchema,
});

const actionReceiptSchema = Schema.Struct({
  kind: shortCodeSchema,
  status: actionReceiptStatusSchema,
  confirmedAt: Schema.NullOr(isoDateTimeSchema),
  evidence: jsonRecordSchema,
});

const successCriterionSchema = Schema.Struct({
  id: idSchema,
  description: mediumTextSchema,
  satisfied: Schema.Boolean,
});

const goalConstraintSchema = Schema.Struct({
  id: idSchema,
  kind: shortCodeSchema,
  description: mediumTextSchema,
});

const goalTitleSchema = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(500));
const goalDesiredOutcomeSchema = longTextSchema;

const goalSchema = Schema.Struct({
  id: idSchema,
  profileId: idSchema,
  title: goalTitleSchema,
  desiredOutcome: goalDesiredOutcomeSchema,
  status: goalStatusSchema,
  horizon: goalHorizonSchema,
  successCriteria: Schema.Array(successCriterionSchema).check(Schema.isMaxLength(32)),
  constraints: Schema.Array(goalConstraintSchema).check(Schema.isMaxLength(32)),
  autonomyMode: autonomyModeSchema,
  planVersion: nonNegativeIntSchema,
  nextReviewAt: Schema.NullOr(isoDateTimeSchema),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});

const commitmentSchema = Schema.Struct({
  id: idSchema,
  profileId: idSchema,
  goalId: Schema.NullOr(idSchema),
  kind: commitmentKindSchema,
  status: commitmentStatusSchema,
  owner: commitmentOwnerSchema,
  title: boundedTitleSchema,
  dueAt: Schema.NullOr(isoDateTimeSchema),
  evidenceIds: Schema.Array(idSchema).check(Schema.isMaxLength(64)),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});

const decisionCandidateSchema = Schema.Struct({
  id: idSchema,
  kind: shortCodeSchema,
  title: boundedTitleSchema,
  rationale: longTextSchema,
  reversibility: actionReversibilitySchema,
  authority: authorityLevelSchema,
  eligible: Schema.Boolean,
});

const policyResultSchema = Schema.Struct({
  permitted: Schema.Boolean,
  route: decisionRouteSchema,
  reasons: Schema.Array(nonEmptyTrimmedSchema).check(Schema.isMaxLength(32)),
  policyVersion: shortCodeSchema,
});

const decisionSchema = Schema.Struct({
  id: idSchema,
  profileId: idSchema,
  goalId: Schema.NullOr(idSchema),
  kind: decisionKindSchema,
  trigger: shortCodeSchema,
  stateFingerprint: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(256)),
  route: decisionRouteSchema,
  policyResult: policyResultSchema,
  createdAt: isoDateTimeSchema,
});

const decisionFeedbackSchema = Schema.Struct({
  id: idSchema,
  decisionId: idSchema,
  profileId: idSchema,
  kind: decisionFeedbackKindSchema,
  candidateId: Schema.NullOr(idSchema),
  note: Schema.NullOr(mediumTextSchema),
  createdAt: isoDateTimeSchema,
});

const actionProposalSchema = Schema.Struct({
  id: idSchema,
  profileId: idSchema,
  goalId: Schema.NullOr(idSchema),
  decisionId: idSchema,
  candidateId: idSchema,
  kind: shortCodeSchema,
  title: boundedTitleSchema,
  expectedOutcome: longTextSchema,
  reversibility: actionReversibilitySchema,
  requiredAuthority: authorityLevelSchema,
  input: jsonRecordSchema,
  status: actionProposalStatusSchema,
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});

const actionAuthorizationSchema = Schema.Struct({
  id: idSchema,
  proposalId: idSchema,
  profileId: idSchema,
  mode: actionAuthorizationModeSchema,
  grantedBy: actionAuthorizationGrantorSchema,
  constraints: jsonRecordSchema,
  expiresAt: Schema.NullOr(isoDateTimeSchema),
  revokedAt: Schema.NullOr(isoDateTimeSchema),
  createdAt: isoDateTimeSchema,
});

const commitmentStatusUpdateActionInputSchema = Schema.Struct({
  operation: Schema.Literal("commitment_status_update"),
  commitmentId: idSchema,
  expectedStatus: commitmentStatusSchema,
  nextStatus: commitmentStatusSchema,
});

const telegramMessageSendActionInputSchema = Schema.Struct({
  operation: Schema.Literal("telegram_message_send"),
  messageKind: Schema.Literal("daily_summary"),
  targetAlias: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120))),
  targetId: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(300))),
  text: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(20_000)),
}).check(
  Schema.makeFilter((value: { readonly targetAlias: string | null; readonly targetId: string | null }) =>
    value.targetAlias !== null || value.targetId !== null
      ? undefined
      : {
          path: ["targetAlias"],
          issue: "A Telegram target alias or target ID is required",
        }
  )
);

const actionRunInputSchema = Schema.Union([commitmentStatusUpdateActionInputSchema, telegramMessageSendActionInputSchema]);

const actionRunSchema = Schema.Struct({
  id: idSchema,
  profileId: idSchema,
  proposalId: idSchema,
  authorizationId: idSchema,
  idempotencyKey: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(256)),
  status: actionRunStatusSchema,
  input: actionRunInputSchema,
  attempt: nonNegativeIntSchema,
  maxAttempts: positiveIntSchema,
  leaseOwner: Schema.NullOr(nonEmptyTrimmedSchema),
  leaseExpiresAt: Schema.NullOr(isoDateTimeSchema),
  checkpoint: Schema.NullOr(actionRunCheckpointSchema),
  receipt: Schema.NullOr(actionReceiptSchema),
  result: Schema.NullOr(jsonRecordSchema),
  error: Schema.NullOr(jsonRecordSchema),
  createdAt: isoDateTimeSchema,
  startedAt: Schema.NullOr(isoDateTimeSchema),
  finishedAt: Schema.NullOr(isoDateTimeSchema),
  updatedAt: isoDateTimeSchema,
});

const goalCreateSchema = Schema.Struct({
  title: goalTitleSchema,
  desiredOutcome: goalDesiredOutcomeSchema,
  status: Schema.optional(goalStatusSchema),
  horizon: Schema.optional(goalHorizonSchema),
  successCriteria: Schema.optional(Schema.Array(successCriterionSchema).check(Schema.isMaxLength(32))),
  constraints: Schema.optional(Schema.Array(goalConstraintSchema).check(Schema.isMaxLength(32))),
  autonomyMode: Schema.optional(autonomyModeSchema),
  planVersion: Schema.optional(nonNegativeIntSchema),
  nextReviewAt: Schema.optional(Schema.NullOr(isoDateTimeSchema)),
});

const commitmentCreateSchema = Schema.Struct({
  goalId: Schema.NullOr(idSchema),
  kind: commitmentKindSchema,
  status: commitmentStatusSchema,
  owner: commitmentOwnerSchema,
  title: boundedTitleSchema,
  dueAt: Schema.NullOr(isoDateTimeSchema),
  evidenceIds: Schema.Array(idSchema).check(Schema.isMaxLength(64)),
});

const goalUpdateSchema = Schema.Struct({
  title: Schema.optional(goalTitleSchema),
  desiredOutcome: Schema.optional(goalDesiredOutcomeSchema),
  status: Schema.optional(goalStatusSchema),
  horizon: Schema.optional(goalHorizonSchema),
  successCriteria: Schema.optional(Schema.Array(successCriterionSchema).check(Schema.isMaxLength(32))),
  constraints: Schema.optional(Schema.Array(goalConstraintSchema).check(Schema.isMaxLength(32))),
  autonomyMode: Schema.optional(autonomyModeSchema),
  planVersion: Schema.optional(nonNegativeIntSchema),
  nextReviewAt: Schema.optional(Schema.NullOr(isoDateTimeSchema)),
}).check(Schema.makeFilter((value) => (Object.keys(value).length > 0 ? undefined : "At least one goal field is required")));

const commitmentUpdateSchema = Schema.Struct({
  status: Schema.optional(commitmentStatusSchema),
  title: Schema.optional(boundedTitleSchema),
  dueAt: Schema.optional(Schema.NullOr(isoDateTimeSchema)),
  evidenceIds: Schema.optional(Schema.Array(idSchema).check(Schema.isMaxLength(64))),
}).check(Schema.makeFilter((value) => (Object.keys(value).length > 0 ? undefined : "At least one commitment field is required")));

const goalParamSchema = Schema.Struct({
  goalId: idSchema,
});

const nextActionEvaluationCreateSchema = Schema.Struct({
  goalId: Schema.optional(idSchema),
});

const decisionFeedbackCreateSchema = Schema.Struct({
  kind: decisionFeedbackKindSchema,
  candidateId: Schema.optional(idSchema),
  note: Schema.optional(mediumTextSchema),
});

const actionProposalCreateSchema = Schema.Struct({
  candidateId: idSchema,
  expectedOutcome: longTextSchema,
  input: jsonRecordSchema.pipe(Schema.withDecodingDefault(Effect.succeed({}))),
});

const actionAuthorizationCreateSchema = Schema.Struct({
  mode: actionAuthorizationModeSchema,
  constraints: jsonRecordSchema.pipe(Schema.withDecodingDefault(Effect.succeed({}))),
  expiresAt: Schema.optional(Schema.NullOr(isoDateTimeSchema)),
});

const actionRunCreateSchema = Schema.Struct({
  authorizationId: idSchema,
  input: actionRunInputSchema,
});

const telegramChannelTargetSchema = Schema.Struct({
  alias: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  label: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
});

const telegramDraftCreateSchema = Schema.Struct({
  goalId: Schema.optional(idSchema),
  targetAlias: Schema.optional(Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)))),
  targetId: Schema.optional(Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(300)))),
  text: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(20_000)),
  title: Schema.optional(boundedTitleSchema),
  expectedOutcome: longTextSchema,
}).check(
  Schema.makeFilter((value: { readonly targetAlias?: string | null | undefined; readonly targetId?: string | null | undefined }) =>
    value.targetAlias || value.targetId
      ? undefined
      : {
          path: ["targetAlias"],
          issue: "A Telegram target alias or target ID is required",
        }
  )
);

const goalPromptContextSchema = Schema.Struct({
  activeGoals: Schema.Array(
    Schema.Struct({
      id: idSchema,
      title: goalTitleSchema,
      desiredOutcome: goalDesiredOutcomeSchema,
      horizon: goalHorizonSchema,
    })
  ).check(Schema.isMaxLength(5)),
  openCommitments: Schema.Array(
    Schema.Struct({
      goalId: Schema.NullOr(idSchema),
      title: boundedTitleSchema,
      status: Schema.Literals(["open", "blocked"]),
      dueAt: Schema.NullOr(isoDateTimeSchema),
    })
  ).check(Schema.isMaxLength(12)),
});

const nowOverviewSchema = Schema.Struct({
  activeGoals: Schema.Array(goalSchema),
  openCommitments: Schema.Array(commitmentSchema),
  recentDecisions: Schema.Array(decisionSchema),
  nextReviewAt: Schema.NullOr(isoDateTimeSchema),
  suggestedAction: Schema.NullOr(decisionCandidateSchema),
  suggestedDecisionId: Schema.NullOr(idSchema),
});

export {
  actionAuthorizationGrantorSchema,
  actionAuthorizationModeSchema,
  actionAuthorizationSchema,
  actionProposalSchema,
  actionProposalStatusSchema,
  actionReceiptSchema,
  actionReceiptStatusSchema,
  actionReversibilitySchema,
  actionRunCheckpointSchema,
  actionRunInputSchema,
  actionRunSchema,
  actionRunStatusSchema,
  authorityLevelSchema,
  autonomyModeSchema,
  commitmentKindSchema,
  commitmentOwnerSchema,
  commitmentSchema,
  commitmentStatusSchema,
  decisionCandidateSchema,
  decisionFeedbackKindSchema,
  decisionFeedbackSchema,
  decisionKindSchema,
  decisionRouteSchema,
  decisionSchema,
  goalConstraintSchema,
  goalHorizonSchema,
  goalSchema,
  goalStatusSchema,
  policyResultSchema,
  successCriterionSchema,
  telegramMessageSendActionInputSchema,
};

export type Goal = typeof goalSchema.Type;
export type Commitment = typeof commitmentSchema.Type;
export type Decision = typeof decisionSchema.Type;
export type DecisionCandidate = typeof decisionCandidateSchema.Type;
export type DecisionFeedback = typeof decisionFeedbackSchema.Type;
export type ActionProposal = typeof actionProposalSchema.Type;
export type ActionAuthorization = typeof actionAuthorizationSchema.Type;
export type ActionRun = typeof actionRunSchema.Type;
export type ActionRunInput = typeof actionRunInputSchema.Type;
export type ActionReceipt = typeof actionReceiptSchema.Type;
export type ActionRunCheckpoint = typeof actionRunCheckpointSchema.Type;
export type PolicyResult = typeof policyResultSchema.Type;
export type DecisionRoute = typeof decisionRouteSchema.Type;
export type AutonomyMode = typeof autonomyModeSchema.Type;
export type TelegramChannelTarget = typeof telegramChannelTargetSchema.Type;

export {
  actionAuthorizationCreateSchema,
  actionProposalCreateSchema,
  actionRunCreateSchema,
  commitmentCreateSchema,
  commitmentUpdateSchema,
  decisionFeedbackCreateSchema,
  goalCreateSchema,
  goalParamSchema,
  goalPromptContextSchema,
  goalUpdateSchema,
  nextActionEvaluationCreateSchema,
  nowOverviewSchema,
  telegramChannelTargetSchema,
  telegramDraftCreateSchema,
};
export type GoalPromptContext = typeof goalPromptContextSchema.Type;
export type NowOverview = typeof nowOverviewSchema.Type;
export type GoalUpdate = typeof goalUpdateSchema.Type;
export type CommitmentUpdate = typeof commitmentUpdateSchema.Type;
