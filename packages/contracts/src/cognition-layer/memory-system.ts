import { array, type Infer, isoDateTimeString, literals, nullable, optional, record, Schema, standardSchema, trimmedString } from "../schema";

import { memoryTypeSchema } from "./memory";

const nonEmptyStringSchema = trimmedString({ min: 1 });
const unitIntervalSchema = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1));
const positiveIntSchema = Schema.Int.check(Schema.isGreaterThan(0));

const memoryStoreKindSchema = standardSchema(literals(["temporal", "graph", "knowledge"]));

const retrievalReasonSchema = standardSchema(
  literals(["explicit_reference", "topic_continuity", "task_followup", "relationship_lookup", "world_knowledge", "hybrid"])
);

const retrievalIntentSchema = standardSchema(
  literals(["personal_history", "task_state", "relationship_state", "topic_continuity", "world_knowledge", "hybrid"])
);

const retrievalActivationModeSchema = standardSchema(literals(["prefetch", "defer_to_tool", "skip"]));

const temporalMemorySourceTierSchema = standardSchema(literals(["vector_hit", "unresolved_carryover", "recent_continuity"]));

const knowledgeRetrievalQueryFields = {
  query: trimmedString({ min: 1 }),
  keywords: array(Schema.String),
  limit: positiveIntSchema,
} satisfies Schema.Struct.Fields;

const knowledgeRetrievalQuerySchema = standardSchema(Schema.Struct(knowledgeRetrievalQueryFields));

const temporalRetrievalQuerySchema = standardSchema(
  Schema.Struct({
    ...knowledgeRetrievalQueryFields,
    targetPools: array(literals(["unresolved", "recent", "global"])),
    expectedTypes: array(memoryTypeSchema),
  })
);

const graphRetrievalQuerySchema = standardSchema(
  Schema.Struct({
    seedTerms: array(Schema.String),
    relationTypes: array(Schema.String),
    maxDepth: positiveIntSchema,
    limit: positiveIntSchema,
  })
);

const retrievalIntentProfileSchema = standardSchema(
  Schema.Struct({
    personalHistory: unitIntervalSchema,
    relationshipState: unitIntervalSchema,
    taskState: unitIntervalSchema,
    topicContinuity: unitIntervalSchema,
    worldKnowledge: unitIntervalSchema,
  })
);

const storeActivationDecisionSchema = standardSchema(
  Schema.Struct({
    mode: retrievalActivationModeSchema,
    score: unitIntervalSchema,
    reasons: array(Schema.String),
  })
);

const storeActivationPlanSchema = standardSchema(
  Schema.Struct({
    temporal: storeActivationDecisionSchema,
    graph: storeActivationDecisionSchema,
    knowledge: storeActivationDecisionSchema,
  })
);

const storeQuerySetSchema = standardSchema(
  Schema.Struct({
    temporal: nullable(temporalRetrievalQuerySchema),
    graph: nullable(graphRetrievalQuerySchema),
    knowledge: nullable(knowledgeRetrievalQuerySchema),
  })
);

const retrievalPlanSchema = standardSchema(
  Schema.Struct({
    intent: retrievalIntentSchema,
    intentProfile: retrievalIntentProfileSchema,
    activation: storeActivationPlanSchema,
    queries: storeQuerySetSchema,
    reasons: array(retrievalReasonSchema),
    stores: array(memoryStoreKindSchema),
  })
);

const evidenceSourceTypeSchema = standardSchema(literals(["message", "memory", "knowledge_chunk", "document", "manual"]));

const evidenceKindSchema = standardSchema(literals(["memory", "entity", "event", "task", "fact", "chunk", "relation"]));

const evidenceProvenanceSchema = standardSchema(
  Schema.Struct({
    sourceType: evidenceSourceTypeSchema,
    sourceId: nonEmptyStringSchema,
    citationLabel: optional(nonEmptyStringSchema),
  })
);

const evidenceItemSchema = standardSchema(
  Schema.Struct({
    id: nonEmptyStringSchema,
    store: memoryStoreKindSchema,
    kind: evidenceKindSchema,
    title: nullable(Schema.String),
    content: nonEmptyStringSchema,
    score: Schema.Finite,
    confidence: nullable(Schema.Finite),
    recency: nullable(Schema.Finite),
    retrievalReason: retrievalReasonSchema,
    provenance: evidenceProvenanceSchema,
    metadata: record(Schema.Unknown),
  })
);

const workingMemoryOpenLoopSchema = standardSchema(
  Schema.Struct({
    id: nonEmptyStringSchema,
    summary: nonEmptyStringSchema,
    sourceStore: memoryStoreKindSchema,
  })
);

const workingMemoryFocusSchema = standardSchema(literals(["support", "reflection", "planning", "continuity", "knowledge", "open"]));

const workingMemoryConstraintKindSchema = literals(["emotional_safety", "task_continuity", "relationship_consistency", "knowledge_grounding"]);

const workingMemoryConstraintSchema = standardSchema(
  Schema.Struct({
    kind: workingMemoryConstraintKindSchema,
    content: nonEmptyStringSchema,
    sourceIds: array(nonEmptyStringSchema),
  })
);

const workingMemoryActionCandidateKindSchema = literals([
  "offer_supportive_followup",
  "resolve_open_loop",
  "ground_answer_in_world_facts",
  "clarify_relationship_context",
]);

const workingMemoryActionCandidateSchema = standardSchema(
  Schema.Struct({
    kind: workingMemoryActionCandidateKindSchema,
    content: nonEmptyStringSchema,
    score: unitIntervalSchema,
    sourceIds: array(nonEmptyStringSchema),
  })
);

const workingMemorySchema = standardSchema(
  Schema.Struct({
    focus: workingMemoryFocusSchema,
    relationshipState: array(evidenceItemSchema),
    emotionalState: array(evidenceItemSchema),
    personalContext: array(evidenceItemSchema),
    activeTasks: array(evidenceItemSchema),
    openLoops: array(workingMemoryOpenLoopSchema),
    worldFacts: array(evidenceItemSchema),
    constraints: array(workingMemoryConstraintSchema),
    actionCandidates: array(workingMemoryActionCandidateSchema),
  })
);

const memorySliceSchema = standardSchema(
  Schema.Struct({
    id: nonEmptyStringSchema,
    content: nonEmptyStringSchema,
    type: memoryTypeSchema,
    keywords: array(nonEmptyStringSchema),
    unresolved: Schema.Boolean,
    createdAt: isoDateTimeString,
  })
);

export {
  evidenceItemSchema,
  evidenceKindSchema,
  evidenceProvenanceSchema,
  evidenceSourceTypeSchema,
  graphRetrievalQuerySchema,
  knowledgeRetrievalQuerySchema,
  memorySliceSchema,
  memoryStoreKindSchema,
  retrievalActivationModeSchema,
  retrievalIntentProfileSchema,
  retrievalIntentSchema,
  retrievalPlanSchema,
  retrievalReasonSchema,
  storeActivationDecisionSchema,
  storeActivationPlanSchema,
  storeQuerySetSchema,
  temporalMemorySourceTierSchema,
  temporalRetrievalQuerySchema,
  workingMemoryActionCandidateSchema,
  workingMemoryConstraintSchema,
  workingMemoryFocusSchema,
  workingMemoryOpenLoopSchema,
  workingMemorySchema,
};

export type MemoryStoreKind = Infer<typeof memoryStoreKindSchema>;
export type RetrievalActivationMode = Infer<typeof retrievalActivationModeSchema>;
export type RetrievalReason = Infer<typeof retrievalReasonSchema>;
export type RetrievalIntent = Infer<typeof retrievalIntentSchema>;
export type RetrievalIntentProfile = Infer<typeof retrievalIntentProfileSchema>;
export type TemporalMemorySourceTier = Infer<typeof temporalMemorySourceTierSchema>;
export type RetrievalPlan = Infer<typeof retrievalPlanSchema>;
export type TemporalRetrievalQuery = Infer<typeof temporalRetrievalQuerySchema>;
export type GraphRetrievalQuery = Infer<typeof graphRetrievalQuerySchema>;
export type KnowledgeRetrievalQuery = Infer<typeof knowledgeRetrievalQuerySchema>;
export type StoreActivationDecision = Infer<typeof storeActivationDecisionSchema>;
export type StoreActivationPlan = Infer<typeof storeActivationPlanSchema>;
export type StoreQuerySet = Infer<typeof storeQuerySetSchema>;
export type EvidenceSourceType = Infer<typeof evidenceSourceTypeSchema>;
export type EvidenceKind = Infer<typeof evidenceKindSchema>;
export type EvidenceProvenance = Infer<typeof evidenceProvenanceSchema>;
export type EvidenceItem = Infer<typeof evidenceItemSchema>;
export type MemorySlice = Infer<typeof memorySliceSchema>;
export type WorkingMemoryActionCandidate = Infer<typeof workingMemoryActionCandidateSchema>;
export type WorkingMemoryConstraint = Infer<typeof workingMemoryConstraintSchema>;
export type WorkingMemoryFocus = Infer<typeof workingMemoryFocusSchema>;
export type WorkingMemoryOpenLoop = Infer<typeof workingMemoryOpenLoopSchema>;
export type WorkingMemory = Infer<typeof workingMemorySchema>;
