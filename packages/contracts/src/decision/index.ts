import { idSchema, isoDateTimeSchema } from "../platform/common/base";
import {
  array,
  defaulted,
  type Infer,
  literal,
  literals,
  nullable,
  nullableOptional,
  optional,
  record,
  refine,
  Schema,
  standardSchema,
  trimmedString,
  union,
} from "../schema";

const shortCodeSchema = trimmedString({ min: 1, max: 128 });
const boundedTitleSchema = trimmedString({ min: 1, max: 1000 });
const mediumTextSchema = trimmedString({ min: 1, max: 2000 });
const longTextSchema = trimmedString({ min: 1, max: 4000 });
const nonEmptyTrimmedSchema = trimmedString({ min: 1 });
const jsonRecordSchema = record(Schema.Unknown);
const nonNegativeIntSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const positiveIntSchema = Schema.Int.check(Schema.isGreaterThan(0));

const goalStatusSchema = standardSchema(literals(["draft", "active", "blocked", "paused", "completed", "abandoned"]));
const goalHorizonSchema = standardSchema(literals(["today", "week", "project", "ongoing"]));
const autonomyModeSchema = standardSchema(literals(["observe", "collaborate", "execute_reversible", "delegate"]));
const commitmentKindSchema = standardSchema(literals(["task", "promise", "deadline", "decision", "dependency"]));
const commitmentStatusSchema = standardSchema(literals(["open", "blocked", "done", "cancelled"]));
const commitmentOwnerSchema = standardSchema(literals(["user", "buni", "external"]));
const decisionKindSchema = standardSchema(literals(["memory_retrieval", "initiative", "next_action", "planning_escalation"]));
const decisionRouteSchema = standardSchema(literals(["deny", "stay_silent", "suggest", "request_confirmation", "execute", "use_system_two"]));
const decisionFeedbackKindSchema = standardSchema(literals(["accepted", "dismissed", "deferred"]));
const actionProposalStatusSchema = standardSchema(literals(["proposed", "authorized", "cancelled", "completed"]));
const actionAuthorizationModeSchema = standardSchema(literals(["deny", "suggest", "request_confirmation", "execute"]));
const actionAuthorizationGrantorSchema = standardSchema(literals(["user", "policy"]));
const actionRunStatusSchema = standardSchema(literals(["queued", "claimed", "running", "succeeded", "failed", "cancelled"]));
const actionReceiptStatusSchema = standardSchema(
  literals(["pending", "local_confirmed", "external_unconfirmed", "external_confirmed", "reconciliation_required"])
);
const actionReversibilitySchema = standardSchema(literals(["reversible", "partially_reversible", "irreversible"]));
const authorityLevelSchema = standardSchema(literals(["none", "suggest", "confirmation", "scoped_execution"]));

const actionRunCheckpointSchema = standardSchema(
  Schema.Struct({
    phase: shortCodeSchema,
    recordedAt: isoDateTimeSchema,
    data: jsonRecordSchema,
  })
);

const actionReceiptSchema = standardSchema(
  Schema.Struct({
    kind: shortCodeSchema,
    status: actionReceiptStatusSchema,
    confirmedAt: nullable(isoDateTimeSchema),
    evidence: jsonRecordSchema,
  })
);

const successCriterionSchema = standardSchema(
  Schema.Struct({
    id: idSchema,
    description: mediumTextSchema,
    satisfied: Schema.Boolean,
  })
);

const goalConstraintSchema = standardSchema(
  Schema.Struct({
    id: idSchema,
    kind: shortCodeSchema,
    description: mediumTextSchema,
  })
);

const goalTitleSchema = trimmedString({ min: 1, max: 500 });
const goalDesiredOutcomeSchema = longTextSchema;

const goalSchema = standardSchema(
  Schema.Struct({
    id: idSchema,
    profileId: idSchema,
    title: goalTitleSchema,
    desiredOutcome: goalDesiredOutcomeSchema,
    status: goalStatusSchema,
    horizon: goalHorizonSchema,
    successCriteria: array(successCriterionSchema, { max: 32 }),
    constraints: array(goalConstraintSchema, { max: 32 }),
    autonomyMode: autonomyModeSchema,
    planVersion: nonNegativeIntSchema,
    nextReviewAt: nullable(isoDateTimeSchema),
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
  })
);

const commitmentSchema = standardSchema(
  Schema.Struct({
    id: idSchema,
    profileId: idSchema,
    goalId: nullable(idSchema),
    kind: commitmentKindSchema,
    status: commitmentStatusSchema,
    owner: commitmentOwnerSchema,
    title: boundedTitleSchema,
    dueAt: nullable(isoDateTimeSchema),
    evidenceIds: array(idSchema, { max: 64 }),
    createdAt: isoDateTimeSchema,
    updatedAt: isoDateTimeSchema,
  })
);

const decisionCandidateSchema = standardSchema(
  Schema.Struct({
    id: idSchema,
    kind: shortCodeSchema,
    title: boundedTitleSchema,
    rationale: longTextSchema,
    reversibility: actionReversibilitySchema,
    authority: authorityLevelSchema,
    eligible: Schema.Boolean,
  })
);

const policyResultSchema = standardSchema(
  Schema.Struct({
    permitted: Schema.Boolean,
    route: decisionRouteSchema,
    reasons: array(nonEmptyTrimmedSchema, { max: 32 }),
    policyVersion: shortCodeSchema,
  })
);

const decisionSchema = standardSchema(
  Schema.Struct({
    id: idSchema,
    profileId: idSchema,
    goalId: nullable(idSchema),
    kind: decisionKindSchema,
    trigger: shortCodeSchema,
    stateFingerprint: trimmedString({ min: 1, max: 256 }),
    route: decisionRouteSchema,
    policyResult: policyResultSchema,
    createdAt: isoDateTimeSchema,
  })
);

const decisionFeedbackSchema = standardSchema(
  Schema.Struct({
    id: idSchema,
    decisionId: idSchema,
    profileId: idSchema,
    kind: decisionFeedbackKindSchema,
    candidateId: nullable(idSchema),
    note: nullable(mediumTextSchema),
    createdAt: isoDateTimeSchema,
  })
);

const actionProposalSchema = standardSchema(
  Schema.Struct({
    id: idSchema,
    profileId: idSchema,
    goalId: nullable(idSchema),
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
  })
);

const actionAuthorizationSchema = standardSchema(
  Schema.Struct({
    id: idSchema,
    proposalId: idSchema,
    profileId: idSchema,
    mode: actionAuthorizationModeSchema,
    grantedBy: actionAuthorizationGrantorSchema,
    constraints: jsonRecordSchema,
    expiresAt: nullable(isoDateTimeSchema),
    revokedAt: nullable(isoDateTimeSchema),
    createdAt: isoDateTimeSchema,
  })
);

const commitmentStatusUpdateActionInputSchema = Schema.Struct({
  operation: literal("commitment_status_update"),
  commitmentId: idSchema,
  expectedStatus: commitmentStatusSchema,
  nextStatus: commitmentStatusSchema,
});

const telegramMessageSendActionInputSchema = standardSchema(
  Schema.Struct({
    operation: literal("telegram_message_send"),
    messageKind: literal("daily_summary"),
    targetAlias: nullable(trimmedString({ min: 1, max: 120 })),
    targetId: nullable(trimmedString({ min: 1, max: 300 })),
    text: trimmedString({ min: 1, max: 20_000 }),
  }).check(
    Schema.makeFilter((value: { readonly targetAlias: string | null; readonly targetId: string | null }) =>
      value.targetAlias !== null || value.targetId !== null
        ? undefined
        : {
            path: ["targetAlias"],
            issue: "A Telegram target alias or target ID is required",
          }
    )
  )
);

const actionRunInputSchema = standardSchema(union([commitmentStatusUpdateActionInputSchema, telegramMessageSendActionInputSchema]));

const actionRunSchema = standardSchema(
  Schema.Struct({
    id: idSchema,
    profileId: idSchema,
    proposalId: idSchema,
    authorizationId: idSchema,
    idempotencyKey: trimmedString({ min: 1, max: 256 }),
    status: actionRunStatusSchema,
    input: actionRunInputSchema,
    attempt: nonNegativeIntSchema,
    maxAttempts: positiveIntSchema,
    leaseOwner: nullable(nonEmptyTrimmedSchema),
    leaseExpiresAt: nullable(isoDateTimeSchema),
    checkpoint: nullable(actionRunCheckpointSchema),
    receipt: nullable(actionReceiptSchema),
    result: nullable(jsonRecordSchema),
    error: nullable(jsonRecordSchema),
    createdAt: isoDateTimeSchema,
    startedAt: nullable(isoDateTimeSchema),
    finishedAt: nullable(isoDateTimeSchema),
    updatedAt: isoDateTimeSchema,
  })
);

const goalCreateSchema = standardSchema(
  Schema.Struct({
    title: goalTitleSchema,
    desiredOutcome: goalDesiredOutcomeSchema,
    status: optional(goalStatusSchema),
    horizon: optional(goalHorizonSchema),
    successCriteria: optional(array(successCriterionSchema, { max: 32 })),
    constraints: optional(array(goalConstraintSchema, { max: 32 })),
    autonomyMode: optional(autonomyModeSchema),
    planVersion: optional(nonNegativeIntSchema),
    nextReviewAt: optional(nullable(isoDateTimeSchema)),
  })
);

const commitmentCreateSchema = standardSchema(
  Schema.Struct({
    goalId: nullable(idSchema),
    kind: commitmentKindSchema,
    status: commitmentStatusSchema,
    owner: commitmentOwnerSchema,
    title: boundedTitleSchema,
    dueAt: nullable(isoDateTimeSchema),
    evidenceIds: array(idSchema, { max: 64 }),
  })
);

const goalUpdateSchema = standardSchema(
  refine(
    Schema.Struct({
      title: optional(goalTitleSchema),
      desiredOutcome: optional(goalDesiredOutcomeSchema),
      status: optional(goalStatusSchema),
      horizon: optional(goalHorizonSchema),
      successCriteria: optional(array(successCriterionSchema, { max: 32 })),
      constraints: optional(array(goalConstraintSchema, { max: 32 })),
      autonomyMode: optional(autonomyModeSchema),
      planVersion: optional(nonNegativeIntSchema),
      nextReviewAt: optional(nullable(isoDateTimeSchema)),
    }),
    (value) => Object.keys(value).length > 0,
    "At least one goal field is required"
  )
);

const commitmentUpdateSchema = standardSchema(
  refine(
    Schema.Struct({
      status: optional(commitmentStatusSchema),
      title: optional(boundedTitleSchema),
      dueAt: optional(nullable(isoDateTimeSchema)),
      evidenceIds: optional(array(idSchema, { max: 64 })),
    }),
    (value) => Object.keys(value).length > 0,
    "At least one commitment field is required"
  )
);

const goalParamSchema = standardSchema(
  Schema.Struct({
    goalId: idSchema,
  })
);

const nextActionEvaluationCreateSchema = standardSchema(
  Schema.Struct({
    goalId: optional(idSchema),
  })
);

const decisionFeedbackCreateSchema = standardSchema(
  Schema.Struct({
    kind: decisionFeedbackKindSchema,
    candidateId: optional(idSchema),
    note: optional(mediumTextSchema),
  })
);

const actionProposalCreateSchema = standardSchema(
  Schema.Struct({
    candidateId: idSchema,
    expectedOutcome: longTextSchema,
    input: defaulted(jsonRecordSchema, {}),
  })
);

const actionAuthorizationCreateSchema = standardSchema(
  Schema.Struct({
    mode: actionAuthorizationModeSchema,
    constraints: defaulted(jsonRecordSchema, {}),
    expiresAt: nullableOptional(isoDateTimeSchema),
  })
);

const actionRunCreateSchema = standardSchema(
  Schema.Struct({
    authorizationId: idSchema,
    input: actionRunInputSchema,
  })
);

const telegramChannelTargetSchema = standardSchema(
  Schema.Struct({
    alias: trimmedString({ min: 1, max: 120 }),
    label: trimmedString({ min: 1, max: 120 }),
  })
);

const telegramDraftCreateSchema = standardSchema(
  Schema.Struct({
    goalId: optional(idSchema),
    targetAlias: nullableOptional(trimmedString({ min: 1, max: 120 })),
    targetId: nullableOptional(trimmedString({ min: 1, max: 300 })),
    text: trimmedString({ min: 1, max: 20_000 }),
    title: optional(boundedTitleSchema),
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
  )
);

const goalPromptContextSchema = standardSchema(
  Schema.Struct({
    activeGoals: array(
      Schema.Struct({
        id: idSchema,
        title: goalTitleSchema,
        desiredOutcome: goalDesiredOutcomeSchema,
        horizon: goalHorizonSchema,
      }),
      { max: 5 }
    ),
    openCommitments: array(
      Schema.Struct({
        goalId: nullable(idSchema),
        title: boundedTitleSchema,
        status: literals(["open", "blocked"]),
        dueAt: nullable(isoDateTimeSchema),
      }),
      { max: 12 }
    ),
  })
);

const nowOverviewSchema = standardSchema(
  Schema.Struct({
    activeGoals: array(goalSchema),
    openCommitments: array(commitmentSchema),
    recentDecisions: array(decisionSchema),
    nextReviewAt: nullable(isoDateTimeSchema),
    suggestedAction: nullable(decisionCandidateSchema),
    suggestedDecisionId: nullable(idSchema),
  })
);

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

export type Goal = Infer<typeof goalSchema>;
export type Commitment = Infer<typeof commitmentSchema>;
export type Decision = Infer<typeof decisionSchema>;
export type DecisionCandidate = Infer<typeof decisionCandidateSchema>;
export type DecisionFeedback = Infer<typeof decisionFeedbackSchema>;
export type ActionProposal = Infer<typeof actionProposalSchema>;
export type ActionAuthorization = Infer<typeof actionAuthorizationSchema>;
export type ActionRun = Infer<typeof actionRunSchema>;
export type ActionRunInput = Infer<typeof actionRunInputSchema>;
export type ActionReceipt = Infer<typeof actionReceiptSchema>;
export type ActionRunCheckpoint = Infer<typeof actionRunCheckpointSchema>;
export type PolicyResult = Infer<typeof policyResultSchema>;
export type DecisionRoute = Infer<typeof decisionRouteSchema>;
export type AutonomyMode = Infer<typeof autonomyModeSchema>;
export type TelegramChannelTarget = Infer<typeof telegramChannelTargetSchema>;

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
export type GoalPromptContext = Infer<typeof goalPromptContextSchema>;
export type NowOverview = Infer<typeof nowOverviewSchema>;
export type GoalUpdate = Infer<typeof goalUpdateSchema>;
export type CommitmentUpdate = Infer<typeof commitmentUpdateSchema>;
