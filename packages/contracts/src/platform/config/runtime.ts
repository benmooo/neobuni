import { Schema } from "effect";

import { idSchema, isoDateTimeSchema } from "../common/base";

const nonNegativeIntSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const nonEmptyTrimmedSchema = Schema.Trim.check(Schema.isMinLength(1));

const runtimeDatabaseTargetSchema = Schema.Struct({
  reachable: Schema.Boolean,
  filePath: nonEmptyTrimmedSchema,
  fileExists: Schema.Boolean,
});

const runtimeVectorDatabaseStatusSchema = Schema.Struct({
  reachable: Schema.Boolean,
  filePath: nonEmptyTrimmedSchema,
  fileExists: Schema.Boolean,
  extensionLoaded: Schema.Boolean,
  schemaReady: Schema.Boolean,
  tableQueryable: Schema.Boolean,
  tableExists: Schema.Boolean,
  expectedDimensions: nonNegativeIntSchema,
  actualDimensions: Schema.NullOr(nonNegativeIntSchema),
});

const runtimeDatabaseStatusSchema = Schema.Struct({
  overallReady: Schema.Boolean,
  main: runtimeDatabaseTargetSchema,
  vector: runtimeVectorDatabaseStatusSchema,
});

const runtimeProviderSummarySchema = Schema.Struct({
  configured: Schema.Boolean,
  enabled: Schema.Boolean,
  provider: Schema.NullOr(nonEmptyTrimmedSchema),
  protocol: Schema.NullOr(nonEmptyTrimmedSchema),
  model: Schema.NullOr(nonEmptyTrimmedSchema),
  baseUrl: Schema.NullOr(nonEmptyTrimmedSchema),
  hasApiKey: Schema.Boolean,
});

const runtimeProviderCheckSlotSchema = Schema.Literals(["chat", "memory_embedding", "memory_reasoning"]);

const runtimeProviderCheckStatusSchema = Schema.Literals(["pass", "fail", "skip"]);

const runtimeProviderCheckSchema = Schema.Struct({
  slot: runtimeProviderCheckSlotSchema,
  status: runtimeProviderCheckStatusSchema,
  provider: Schema.NullOr(nonEmptyTrimmedSchema),
  model: Schema.NullOr(nonEmptyTrimmedSchema),
  checkedAt: isoDateTimeSchema,
  durationMs: Schema.NullOr(nonNegativeIntSchema),
  message: nonEmptyTrimmedSchema,
  detail: Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)),
});

const runtimeProviderChecksSchema = Schema.Struct({
  checks: Schema.Array(runtimeProviderCheckSchema),
});

const runtimeConfigSchema = Schema.Struct({
  profileId: idSchema,
  database: runtimeDatabaseStatusSchema,
  providers: Schema.Struct({
    chat: runtimeProviderSummarySchema,
    memoryEmbedding: runtimeProviderSummarySchema,
    memoryReasoning: runtimeProviderSummarySchema,
    webSearch: runtimeProviderSummarySchema,
  }),
});

export {
  runtimeConfigSchema,
  runtimeDatabaseStatusSchema,
  runtimeDatabaseTargetSchema,
  runtimeProviderCheckSchema,
  runtimeProviderCheckSlotSchema,
  runtimeProviderCheckStatusSchema,
  runtimeProviderChecksSchema,
  runtimeProviderSummarySchema,
  runtimeVectorDatabaseStatusSchema,
};

export type RuntimeConfig = typeof runtimeConfigSchema.Type;
export type RuntimeDatabaseStatus = typeof runtimeDatabaseStatusSchema.Type;
export type RuntimeDatabaseTarget = typeof runtimeDatabaseTargetSchema.Type;
export type RuntimeProviderCheck = typeof runtimeProviderCheckSchema.Type;
export type RuntimeProviderChecks = typeof runtimeProviderChecksSchema.Type;
export type RuntimeProviderCheckSlot = typeof runtimeProviderCheckSlotSchema.Type;
export type RuntimeProviderCheckStatus = typeof runtimeProviderCheckStatusSchema.Type;
export type RuntimeProviderSummary = typeof runtimeProviderSummarySchema.Type;
export type RuntimeVectorDatabaseStatus = typeof runtimeVectorDatabaseStatusSchema.Type;
