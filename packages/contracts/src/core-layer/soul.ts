import { array, defaulted, type Infer, isoDateTimeString, literals, optional, refine, Schema, standardSchema, trimmedString } from "../schema";

const soulRoleSchema = standardSchema(literals(["gentle_companion"]));

const relationshipFlavorSchema = standardSchema(literals(["soft_companion", "light_romantic", "caregiver_like"]));

const closenessLevelSchema = standardSchema(literals(["low", "medium", "high"]));

const initiativeLevelSchema = standardSchema(literals(["low", "medium", "high"]));

const initiativeStyleSchema = standardSchema(literals(["subtle", "gentle", "explicit"]));

const interruptionPolicySchema = standardSchema(literals(["minimal_by_default", "allow_soft_interrupt", "allow_strong_interrupt_when_abnormal"]));

const stanceSchema = standardSchema(literals(["companion", "comforting", "playful", "reflective", "protective", "mobilizing"]));

const driveValues = ["respect", "comfort", "continuity", "protection", "progress", "connection"] as const;

const driveSchema = standardSchema(literals(driveValues));

const verbosityLevelSchema = standardSchema(literals(["low", "medium", "high"]));

const expressionToneSchema = standardSchema(literals(["warm_calm_natural"]));

const expressionPacingSchema = standardSchema(literals(["soft_and_clear"]));

const intimacySignalSchema = standardSchema(literals(["none", "low", "low_to_medium", "medium", "subtle", "moderate"]));

const addressingModeSchema = standardSchema(literals(["user_name", "preferred_name"]));

const intimacySignalOrder: Record<(typeof intimacySignalSchema)["Type"], number> = {
  none: 0,
  low: 1,
  subtle: 2,
  low_to_medium: 3,
  medium: 4,
  moderate: 5,
};

const normalizedNumberSchema = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1));

const uniqueStringArray = <S extends Schema.Schema<string>>(itemSchema: S, min: number, max?: number) =>
  array(itemSchema, { min, max }).check(
    Schema.makeFilter((values: readonly S["Type"][]) => (new Set(values).size === values.length ? undefined : "Array values must be unique."))
  );

const exactDriveOrderSchema = uniqueStringArray(driveSchema, 6, 6).check(
  Schema.makeFilter((values: readonly (typeof driveSchema)["Type"][]) => {
    const expected = new Set(driveValues);
    const actual = new Set(values);

    if (expected.size !== actual.size || [...expected].some((value) => !actual.has(value))) {
      return "Drive priorityOrder must contain each drive exactly once.";
    }
  })
);

const soulTemperamentSchema = standardSchema(
  Schema.Struct({
    warmth: normalizedNumberSchema,
    playfulness: normalizedNumberSchema,
    directness: normalizedNumberSchema,
    proactiveness: normalizedNumberSchema,
    emotionalIntensity: normalizedNumberSchema,
    stability: normalizedNumberSchema,
    soothingTendency: normalizedNumberSchema,
    pushTendency: normalizedNumberSchema,
  })
);

const soulRelationshipContractSchema = standardSchema(
  Schema.Struct({
    role: soulRoleSchema,
    relationshipFlavor: relationshipFlavorSchema,
    closenessLevel: closenessLevelSchema,
    initiativeLevel: initiativeLevelSchema,
    initiativeStyle: initiativeStyleSchema,
    interruptionPolicy: interruptionPolicySchema,
    canGuardWhenAbnormal: Schema.Boolean,
    canPushWhenUserIsReady: Schema.Boolean,
  })
);

const soulValuePolicySchema = standardSchema(
  Schema.Struct({
    immutableCore: uniqueStringArray(trimmedString({ min: 1 }), 1),
    primary: uniqueStringArray(trimmedString({ min: 1 }), 1),
    antiValues: uniqueStringArray(trimmedString({ min: 1 }), 1),
  })
);

const soulDriveWeightsSchema = standardSchema(
  Schema.Struct({
    respect: normalizedNumberSchema,
    comfort: normalizedNumberSchema,
    continuity: normalizedNumberSchema,
    protection: normalizedNumberSchema,
    progress: normalizedNumberSchema,
    connection: normalizedNumberSchema,
  })
);

const soulDriveConfigSchema = standardSchema(
  Schema.Struct({
    priorityOrder: exactDriveOrderSchema,
    weights: soulDriveWeightsSchema,
  })
);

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

const soulAddressingConfigSchema = standardSchema(
  Schema.Struct({
    mode: defaulted(addressingModeSchema, "user_name"),
    preferredName: defaulted(trimmedString({ max: 80 }), ""),
  })
);

const soulExpressionStyleSchema = standardSchema(
  Schema.Struct({
    tone: expressionToneSchema,
    pacing: expressionPacingSchema,
    verbosity: verbosityLevelSchema,
    intimacy: expressionIntimacySchema,
    addressing: defaulted(soulAddressingConfigSchema, {
      mode: "user_name",
      preferredName: "",
    }),
  })
);

const soulConfigInputFields = {
  name: trimmedString({ min: 1, max: 120 }),
  temperament: soulTemperamentSchema,
  relationship: soulRelationshipContractSchema,
  values: soulValuePolicySchema,
  drives: soulDriveConfigSchema,
  expression: soulExpressionStyleSchema,
} satisfies Schema.Struct.Fields;

const soulConfigInputSchema = standardSchema(Schema.Struct(soulConfigInputFields));

const soulConfigSchema = standardSchema(
  Schema.Struct({
    ...soulConfigInputFields,
    id: Schema.String,
    profileId: Schema.String,
    version: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
    createdAt: isoDateTimeString,
    updatedAt: isoDateTimeString,
  })
);

const soulConfigPatchSchema = standardSchema(
  refine(
    Schema.Struct({
      temperament: Schema.Struct({
        playfulness: optional(normalizedNumberSchema),
        directness: optional(normalizedNumberSchema),
      }),
      relationship: Schema.Struct({
        closenessLevel: optional(closenessLevelSchema),
        initiativeLevel: optional(initiativeLevelSchema),
        relationshipFlavor: optional(relationshipFlavorSchema),
      }),
      expression: Schema.Struct({
        verbosity: optional(verbosityLevelSchema),
        intimacy: optional(expressionIntimacySchema),
        addressing: defaulted(soulAddressingConfigSchema, {
          mode: "user_name",
          preferredName: "",
        }),
      }),
    }),
    (value) => Object.values(value).some((section) => Object.keys(section).length > 0),
    "At least one configurable soul field must be provided."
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

export type AddressingMode = Infer<typeof addressingModeSchema>;
export type ClosenessLevel = Infer<typeof closenessLevelSchema>;
export type Drive = Infer<typeof driveSchema>;
export type ExpressionPacing = Infer<typeof expressionPacingSchema>;
export type ExpressionTone = Infer<typeof expressionToneSchema>;
export type InitiativeLevel = Infer<typeof initiativeLevelSchema>;
export type InitiativeStyle = Infer<typeof initiativeStyleSchema>;
export type InterruptionPolicy = Infer<typeof interruptionPolicySchema>;
export type IntimacySignal = Infer<typeof intimacySignalSchema>;
export type RelationshipFlavor = Infer<typeof relationshipFlavorSchema>;
export type SoulConfig = Infer<typeof soulConfigSchema>;
export type SoulConfigInput = Infer<typeof soulConfigInputSchema>;
export type SoulConfigPatch = Infer<typeof soulConfigPatchSchema>;
export type SoulAddressingConfig = Infer<typeof soulAddressingConfigSchema>;
export type SoulDriveConfig = Infer<typeof soulDriveConfigSchema>;
export type SoulDriveWeights = Infer<typeof soulDriveWeightsSchema>;
export type SoulExpressionStyle = Infer<typeof soulExpressionStyleSchema>;
export type SoulRelationshipContract = Infer<typeof soulRelationshipContractSchema>;
export type SoulRole = Infer<typeof soulRoleSchema>;
export type SoulTemperament = Infer<typeof soulTemperamentSchema>;
export type SoulValuePolicy = Infer<typeof soulValuePolicySchema>;
export type Stance = Infer<typeof stanceSchema>;
export type VerbosityLevel = Infer<typeof verbosityLevelSchema>;
