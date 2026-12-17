import { Schema } from "effect";
import { isoDateTimeSchema } from "../platform/common/base";

import { memoryTypeSchema } from "./memory";

const nonEmptyStringSchema = Schema.Trim.check(Schema.isMinLength(1));
const unitIntervalSchema = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1));
const positiveIntSchema = Schema.Int.check(Schema.isGreaterThan(0));

const memoryStoreKindSchema = Schema.Literals(["temporal", "graph", "knowledge"]);

const retrievalReasonSchema = Schema.Literals(["explicit_reference", "topic_continuity", "task_followup", "relationship_lookup", "world_knowledge", "hybrid"]);

const retrievalIntentSchema = Schema.Literals(["personal_history", "task_state", "relationship_state", "topic_continuity", "world_knowledge", "hybrid"]);

const retrievalActivationModeSchema = Schema.Literals(["prefetch", "defer_to_tool", "skip"]);

const temporalMemorySourceTierSchema = Schema.Literals(["vector_hit", "unresolved_carryover", "recent_continuity"]);

const knowledgeRetrievalQueryFields = {
  query: Schema.Trim.check(Schema.isMinLength(1)),
  keywords: Schema.mutable(Schema.Array(Schema.String)),
  limit: positiveIntSchema,
} satisfies Schema.Struct.Fields;

const knowledgeRetrievalQuerySchema = Schema.Struct(knowledgeRetrievalQueryFields);

const temporalRetrievalQuerySchema = Schema.Struct({
  ...knowledgeRetrievalQueryFields,
  targetPools: Schema.Array(Schema.Literals(["unresolved", "recent", "global"])),
  expectedTypes: Schema.Array(memoryTypeSchema),
});

const graphRetrievalQuerySchema = Schema.Struct({
  seedTerms: Schema.Array(Schema.String),
  relationTypes: Schema.Array(Schema.String),
  maxDepth: positiveIntSchema,
  limit: positiveIntSchema,
});

const retrievalIntentProfileSchema = Schema.Struct({
  personalHistory: unitIntervalSchema,
  relationshipState: unitIntervalSchema,
  taskState: unitIntervalSchema,
  topicContinuity: unitIntervalSchema,
  worldKnowledge: unitIntervalSchema,
});

const storeActivationDecisionSchema = Schema.Struct({
  mode: retrievalActivationModeSchema,
  score: unitIntervalSchema,
  reasons: Schema.Array(Schema.String),
});

const storeActivationPlanSchema = Schema.Struct({
  temporal: storeActivationDecisionSchema,
  graph: storeActivationDecisionSchema,
  knowledge: storeActivationDecisionSchema,
});

const storeQuerySetSchema = Schema.Struct({
  temporal: Schema.NullOr(temporalRetrievalQuerySchema),
  graph: Schema.NullOr(graphRetrievalQuerySchema),
  knowledge: Schema.NullOr(knowledgeRetrievalQuerySchema),
});

const retrievalPlanSchema = Schema.Struct({
  intent: retrievalIntentSchema,
  intentProfile: retrievalIntentProfileSchema,
  activation: storeActivationPlanSchema,
  queries: storeQuerySetSchema,
  reasons: Schema.Array(retrievalReasonSchema),
  stores: Schema.Array(memoryStoreKindSchema),
});

const evidenceSourceTypeSchema = Schema.Literals(["message", "memory", "knowledge_chunk", "document", "manual"]);

const evidenceKindSchema = Schema.Literals(["memory", "entity", "event", "task", "fact", "chunk", "relation"]);

const evidenceProvenanceSchema = Schema.Struct({
  sourceType: evidenceSourceTypeSchema,
  sourceId: nonEmptyStringSchema,
  citationLabel: Schema.optional(nonEmptyStringSchema),
});

const evidenceItemSchema = Schema.Struct({
  id: nonEmptyStringSchema,
  store: memoryStoreKindSchema,
  kind: evidenceKindSchema,
  title: Schema.NullOr(Schema.String),
  content: nonEmptyStringSchema,
  score: Schema.Finite,
  confidence: Schema.NullOr(Schema.Finite),
  recency: Schema.NullOr(Schema.Finite),
  retrievalReason: retrievalReasonSchema,
  provenance: evidenceProvenanceSchema,
  metadata: Schema.Record(Schema.String, Schema.Unknown),
});

const workingMemoryOpenLoopSchema = Schema.Struct({
  id: nonEmptyStringSchema,
  summary: nonEmptyStringSchema,
  sourceStore: memoryStoreKindSchema,
});

const workingMemoryFocusSchema = Schema.Literals(["support", "reflection", "planning", "continuity", "knowledge", "open"]);

const workingMemoryConstraintKindSchema = Schema.Literals(["emotional_safety", "task_continuity", "relationship_consistency", "knowledge_grounding"]);

const workingMemoryConstraintSchema = Schema.Struct({
  kind: workingMemoryConstraintKindSchema,
  content: nonEmptyStringSchema,
  sourceIds: Schema.Array(nonEmptyStringSchema),
});

const workingMemoryActionCandidateKindSchema = Schema.Literals([
  "offer_supportive_followup",
  "resolve_open_loop",
  "ground_answer_in_world_facts",
  "clarify_relationship_context",
]);

const workingMemoryActionCandidateSchema = Schema.Struct({
  kind: workingMemoryActionCandidateKindSchema,
  content: nonEmptyStringSchema,
  score: unitIntervalSchema,
  sourceIds: Schema.Array(nonEmptyStringSchema),
});

const workingMemorySchema = Schema.Struct({
  focus: workingMemoryFocusSchema,
  relationshipState: Schema.Array(evidenceItemSchema),
  emotionalState: Schema.Array(evidenceItemSchema),
  personalContext: Schema.Array(evidenceItemSchema),
  activeTasks: Schema.Array(evidenceItemSchema),
  openLoops: Schema.Array(workingMemoryOpenLoopSchema),
  worldFacts: Schema.Array(evidenceItemSchema),
  constraints: Schema.Array(workingMemoryConstraintSchema),
  actionCandidates: Schema.Array(workingMemoryActionCandidateSchema),
});

const memorySliceSchema = Schema.Struct({
  id: nonEmptyStringSchema,
  content: nonEmptyStringSchema,
  type: memoryTypeSchema,
  keywords: Schema.Array(nonEmptyStringSchema),
  unresolved: Schema.Boolean,
  createdAt: isoDateTimeSchema,
});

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

export type MemoryStoreKind = typeof memoryStoreKindSchema.Type;
export type RetrievalActivationMode = typeof retrievalActivationModeSchema.Type;
export type RetrievalReason = typeof retrievalReasonSchema.Type;
export type RetrievalIntent = typeof retrievalIntentSchema.Type;
export type RetrievalIntentProfile = typeof retrievalIntentProfileSchema.Type;
export type TemporalMemorySourceTier = typeof temporalMemorySourceTierSchema.Type;
export type RetrievalPlan = typeof retrievalPlanSchema.Type;
export type TemporalRetrievalQuery = typeof temporalRetrievalQuerySchema.Type;
export type GraphRetrievalQuery = typeof graphRetrievalQuerySchema.Type;
export type KnowledgeRetrievalQuery = typeof knowledgeRetrievalQuerySchema.Type;
export type StoreActivationDecision = typeof storeActivationDecisionSchema.Type;
export type StoreActivationPlan = typeof storeActivationPlanSchema.Type;
export type StoreQuerySet = typeof storeQuerySetSchema.Type;
export type EvidenceSourceType = typeof evidenceSourceTypeSchema.Type;
export type EvidenceKind = typeof evidenceKindSchema.Type;
export type EvidenceProvenance = typeof evidenceProvenanceSchema.Type;
export type EvidenceItem = typeof evidenceItemSchema.Type;
export type MemorySlice = typeof memorySliceSchema.Type;
export type WorkingMemoryActionCandidate = typeof workingMemoryActionCandidateSchema.Type;
export type WorkingMemoryConstraint = typeof workingMemoryConstraintSchema.Type;
export type WorkingMemoryFocus = typeof workingMemoryFocusSchema.Type;
export type WorkingMemoryOpenLoop = typeof workingMemoryOpenLoopSchema.Type;
export type WorkingMemory = typeof workingMemorySchema.Type;
