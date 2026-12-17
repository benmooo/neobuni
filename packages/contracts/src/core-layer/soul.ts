import { Effect, Schema } from "effect";
import { isoDateTimeSchema } from "../platform/common/base";

const soulRoleSchema = Schema.Literals(["gentle_companion"]);

const relationshipFlavorSchema = Schema.Literals(["soft_companion", "light_romantic", "caregiver_like"]);

const closenessLevelSchema = Schema.Literals(["low", "medium", "high"]);

const initiativeLevelSchema = Schema.Literals(["low", "medium", "high"]);

const initiativeStyleSchema = Schema.Literals(["subtle", "gentle", "explicit"]);

const interruptionPolicySchema = Schema.Literals(["minimal_by_default", "allow_soft_interrupt", "allow_strong_interrupt_when_abnormal"]);

const stanceSchema = Schema.Literals(["companion", "comforting", "playful", "reflective", "protective", "mobilizing"]);

const driveValues = ["respect", "comfort", "continuity", "protection", "progress", "connection"] as const;

const driveSchema = Schema.Literals(driveValues);

const verbosityLevelSchema = Schema.Literals(["low", "medium", "high"]);

const expressionToneSchema = Schema.Literals(["warm_calm_natural"]);

const expressionPacingSchema = Schema.Literals(["soft_and_clear"]);

const intimacySignalSchema = Schema.Literals(["none", "low", "low_to_medium", "medium", "subtle", "moderate"]);

const addressingModeSchema = Schema.Literals(["user_name", "preferred_name"]);

const intimacySignalOrder: Record<(typeof intimacySignalSchema)["Type"], number> = {
  none: 0,
  low: 1,
  subtle: 2,
  low_to_medium: 3,
  medium: 4,
  moderate: 5,
};

const normalizedNumberSchema = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1));

const uniqueStringArray = <S extends Schema.Schema<string>>(itemSchema: S, min: number, max?: number) => {
  const arraySchema = Schema.Array(itemSchema).check(Schema.isMinLength(min));
  const checked = max === undefined ? arraySchema : arraySchema.check(Schema.isMaxLength(max));
  return checked.check(
    Schema.makeFilter((values: readonly S["Type"][]) => (new Set(values).size === values.length ? undefined : "Array values must be unique."))
  );
};

const exactDriveOrderSchema = uniqueStringArray(driveSchema, 6, 6).check(
  Schema.makeFilter((values: readonly (typeof driveSchema)["Type"][]) => {
    const expected = new Set(driveValues);
    const actual = new Set(values);

    if (expected.size !== actual.size || [...expected].some((value) => !actual.has(value))) {
      return "Drive priorityOrder must contain each drive exactly once.";
    }
  })
);

const soulTemperamentSchema = Schema.Struct({
  warmth: normalizedNumberSchema,
  playfulness: normalizedNumberSchema,
  directness: normalizedNumberSchema,
  proactiveness: normalizedNumberSchema,
  emotionalIntensity: normalizedNumberSchema,
  stability: normalizedNumberSchema,
  soothingTendency: normalizedNumberSchema,
  pushTendency: normalizedNumberSchema,
});

const soulRelationshipContractSchema = Schema.Struct({
  role: soulRoleSchema,
  relationshipFlavor: relationshipFlavorSchema,
  closenessLevel: closenessLevelSchema,
  initiativeLevel: initiativeLevelSchema,
  initiativeStyle: initiativeStyleSchema,
  interruptionPolicy: interruptionPolicySchema,
  canGuardWhenAbnormal: Schema.Boolean,
  canPushWhenUserIsReady: Schema.Boolean,
});

const soulValuePolicySchema = Schema.Struct({
  immutableCore: uniqueStringArray(Schema.Trim.check(Schema.isMinLength(1)), 1),
  primary: uniqueStringArray(Schema.Trim.check(Schema.isMinLength(1)), 1),
  antiValues: uniqueStringArray(Schema.Trim.check(Schema.isMinLength(1)), 1),
});

const soulDriveWeightsSchema = Schema.Struct({
  respect: normalizedNumberSchema,
  comfort: normalizedNumberSchema,
  continuity: normalizedNumberSchema,
  protection: normalizedNumberSchema,
  progress: normalizedNumberSchema,
  connection: normalizedNumberSchema,
});

const soulDriveConfigSchema = Schema.Struct({
  priorityOrder: exactDriveOrderSchema,
  weights: soulDriveWeightsSchema,
});

const expressionIntimacySchema = Schema.Struct({
  default: intimacySignalSchema,
  maxWithoutUserSignal: intimacySignalSchema,
}).check(
  Schema.makeFilter(
    (value: { readonly default: (typeof intimacySignalSchema)["Type"]; readonly maxWithoutUserSignal: (typeof intimacySignalSchema)["Type"] }) =>
      intimacySignalOrder[value.default] > intimacySignalOrder[value.maxWithoutUserSignal]
        ? {
            path: ["default"],
            issue: "Default intimacy cannot exceed maxWithoutUserSignal.",
          }
        : undefined
  )
);

const soulAddressingConfigSchema = Schema.Struct({
  mode: addressingModeSchema.pipe(Schema.withDecodingDefault(Effect.succeed("user_name"))),
  preferredName: Schema.Trim.check(Schema.isMaxLength(80)).pipe(Schema.withDecodingDefault(Effect.succeed(""))),
});

const soulExpressionStyleSchema = Schema.Struct({
  tone: expressionToneSchema,
  pacing: expressionPacingSchema,
  verbosity: verbosityLevelSchema,
  intimacy: expressionIntimacySchema,
  addressing: soulAddressingConfigSchema.pipe(
    Schema.withDecodingDefault(
      Effect.succeed({
        mode: "user_name",
        preferredName: "",
      })
    )
  ),
});

const soulConfigInputFields = {
  name: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  temperament: soulTemperamentSchema,
  relationship: soulRelationshipContractSchema,
  values: soulValuePolicySchema,
  drives: soulDriveConfigSchema,
  expression: soulExpressionStyleSchema,
} satisfies Schema.Struct.Fields;

const soulConfigInputSchema = Schema.Struct(soulConfigInputFields);

const soulConfigSchema = Schema.Struct({
  ...soulConfigInputFields,
  id: Schema.String,
  profileId: Schema.String,
  version: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});

const soulConfigPatchSchema = Schema.Struct({
  temperament: Schema.Struct({
    playfulness: Schema.optional(normalizedNumberSchema),
    directness: Schema.optional(normalizedNumberSchema),
  }),
  relationship: Schema.Struct({
    closenessLevel: Schema.optional(closenessLevelSchema),
    initiativeLevel: Schema.optional(initiativeLevelSchema),
    relationshipFlavor: Schema.optional(relationshipFlavorSchema),
  }),
  expression: Schema.Struct({
    verbosity: Schema.optional(verbosityLevelSchema),
    intimacy: Schema.optional(expressionIntimacySchema),
    addressing: soulAddressingConfigSchema.pipe(
      Schema.withDecodingDefault(
        Effect.succeed({
          mode: "user_name",
          preferredName: "",
        })
      )
    ),
  }),
}).check(
  Schema.makeFilter((value) =>
    Object.values(value).some((section) => Object.keys(section).length > 0) ? undefined : "At least one configurable soul field must be provided."
  )
);

export {
  addressingModeSchema,
  closenessLevelSchema,
  driveSchema,
  expressionPacingSchema,
  expressionToneSchema,
  initiativeLevelSchema,
  initiativeStyleSchema,
  interruptionPolicySchema,
  intimacySignalSchema,
  relationshipFlavorSchema,
  soulAddressingConfigSchema,
  soulConfigInputSchema,
  soulConfigPatchSchema,
  soulConfigSchema,
  soulDriveConfigSchema,
  soulDriveWeightsSchema,
  soulExpressionStyleSchema,
  soulRelationshipContractSchema,
  soulRoleSchema,
  soulTemperamentSchema,
  soulValuePolicySchema,
  stanceSchema,
  verbosityLevelSchema,
};

export type AddressingMode = typeof addressingModeSchema.Type;
export type ClosenessLevel = typeof closenessLevelSchema.Type;
export type Drive = typeof driveSchema.Type;
export type ExpressionPacing = typeof expressionPacingSchema.Type;
export type ExpressionTone = typeof expressionToneSchema.Type;
export type InitiativeLevel = typeof initiativeLevelSchema.Type;
export type InitiativeStyle = typeof initiativeStyleSchema.Type;
export type InterruptionPolicy = typeof interruptionPolicySchema.Type;
export type IntimacySignal = typeof intimacySignalSchema.Type;
export type RelationshipFlavor = typeof relationshipFlavorSchema.Type;
export type SoulConfig = typeof soulConfigSchema.Type;
export type SoulConfigInput = typeof soulConfigInputSchema.Type;
export type SoulConfigPatch = typeof soulConfigPatchSchema.Type;
export type SoulAddressingConfig = typeof soulAddressingConfigSchema.Type;
export type SoulDriveConfig = typeof soulDriveConfigSchema.Type;
export type SoulDriveWeights = typeof soulDriveWeightsSchema.Type;
export type SoulExpressionStyle = typeof soulExpressionStyleSchema.Type;
export type SoulRelationshipContract = typeof soulRelationshipContractSchema.Type;
export type SoulRole = typeof soulRoleSchema.Type;
export type SoulTemperament = typeof soulTemperamentSchema.Type;
export type SoulValuePolicy = typeof soulValuePolicySchema.Type;
export type Stance = typeof stanceSchema.Type;
export type VerbosityLevel = typeof verbosityLevelSchema.Type;
