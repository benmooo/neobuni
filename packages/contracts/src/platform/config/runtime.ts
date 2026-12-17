import { array, type Infer, literals, nullable, record, Schema, standardSchema, trimmedString } from "../../schema";

import { idSchema, isoDateTimeSchema } from "../common/base";

const nonNegativeIntSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const nonEmptyTrimmedSchema = trimmedString({ min: 1 });

const runtimeDatabaseTargetSchema = standardSchema(
  Schema.Struct({
    reachable: Schema.Boolean,
    filePath: nonEmptyTrimmedSchema,
    fileExists: Schema.Boolean,
  })
);

const runtimeVectorDatabaseStatusSchema = standardSchema(
  Schema.Struct({
    reachable: Schema.Boolean,
    filePath: nonEmptyTrimmedSchema,
    fileExists: Schema.Boolean,
    extensionLoaded: Schema.Boolean,
    schemaReady: Schema.Boolean,
    tableQueryable: Schema.Boolean,
    tableExists: Schema.Boolean,
    expectedDimensions: nonNegativeIntSchema,
    actualDimensions: nullable(nonNegativeIntSchema),
  })
);

const runtimeDatabaseStatusSchema = standardSchema(
  Schema.Struct({
    overallReady: Schema.Boolean,
    main: runtimeDatabaseTargetSchema,
    vector: runtimeVectorDatabaseStatusSchema,
  })
);

const runtimeProviderSummarySchema = standardSchema(
  Schema.Struct({
    configured: Schema.Boolean,
    enabled: Schema.Boolean,
    provider: nullable(nonEmptyTrimmedSchema),
    protocol: nullable(nonEmptyTrimmedSchema),
    model: nullable(nonEmptyTrimmedSchema),
    baseUrl: nullable(nonEmptyTrimmedSchema),
    hasApiKey: Schema.Boolean,
  })
);

const runtimeProviderCheckSlotSchema = standardSchema(literals(["chat", "memory_embedding", "memory_reasoning"]));

const runtimeProviderCheckStatusSchema = standardSchema(literals(["pass", "fail", "skip"]));

const runtimeProviderCheckSchema = standardSchema(
  Schema.Struct({
    slot: runtimeProviderCheckSlotSchema,
    status: runtimeProviderCheckStatusSchema,
    provider: nullable(nonEmptyTrimmedSchema),
    model: nullable(nonEmptyTrimmedSchema),
    checkedAt: isoDateTimeSchema,
    durationMs: nullable(nonNegativeIntSchema),
    message: nonEmptyTrimmedSchema,
    detail: nullable(record(Schema.Unknown)),
  })
);

const runtimeProviderChecksSchema = standardSchema(
  Schema.Struct({
    checks: array(runtimeProviderCheckSchema),
  })
);

const runtimeConfigSchema = standardSchema(
  Schema.Struct({
    profileId: idSchema,
    database: runtimeDatabaseStatusSchema,
    providers: Schema.Struct({
      chat: runtimeProviderSummarySchema,
      memoryEmbedding: runtimeProviderSummarySchema,
      memoryReasoning: runtimeProviderSummarySchema,
      webSearch: runtimeProviderSummarySchema,
    }),
  })
);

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

export type RuntimeConfig = Infer<typeof runtimeConfigSchema>;
export type RuntimeDatabaseStatus = Infer<typeof runtimeDatabaseStatusSchema>;
export type RuntimeDatabaseTarget = Infer<typeof runtimeDatabaseTargetSchema>;
export type RuntimeProviderCheck = Infer<typeof runtimeProviderCheckSchema>;
export type RuntimeProviderChecks = Infer<typeof runtimeProviderChecksSchema>;
export type RuntimeProviderCheckSlot = Infer<typeof runtimeProviderCheckSlotSchema>;
export type RuntimeProviderCheckStatus = Infer<typeof runtimeProviderCheckStatusSchema>;
export type RuntimeProviderSummary = Infer<typeof runtimeProviderSummarySchema>;
export type RuntimeVectorDatabaseStatus = Infer<typeof runtimeVectorDatabaseStatusSchema>;
