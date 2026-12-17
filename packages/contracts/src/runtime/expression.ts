import { workingMemoryFocusSchema } from "../cognition-layer/memory-system";
import { stanceSchema } from "../core-layer/soul";
import { array, type Infer, literal, literals, nullable, Schema, standardSchema, trimmedString } from "../schema";
import { responseSpecSchema, responseToolPolicySchema } from "./response";

const expressionChannelSchema = standardSchema(literals(["text", "voice", "ui"]));

const expressionSignalStrengthBandSchema = standardSchema(literals(["weak", "medium", "strong"]));

const expressionSignalConsumptionModeSchema = standardSchema(literals(["observe", "context_hint", "decision_input"]));

const expressionSignalDriverSchema = standardSchema(
  Schema.Struct({
    kind: trimmedString({ min: 1 }),
    score: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
    strengthBand: expressionSignalStrengthBandSchema,
    consumptionMode: expressionSignalConsumptionModeSchema,
  })
);

const loadLevelSchema = literals(["low", "medium", "high"]);

const expressionContextSchema = standardSchema(
  Schema.Struct({
    userIntent: nullable(literals(["support", "reflection", "planning", "connection"])),
    emotionalLoad: loadLevelSchema,
    vulnerability: loadLevelSchema,
    protectiveLevel: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(3)),
    primaryStance: stanceSchema,
    workingMemoryFocus: workingMemoryFocusSchema,
  })
);

const expressionCompilerInputBaseFields = {
  responseSpec: responseSpecSchema,
  context: expressionContextSchema,
  signalDrivers: array(expressionSignalDriverSchema, { max: 5 }),
} satisfies Schema.Struct.Fields;

const expressionCompilerInputBaseSchema = standardSchema(Schema.Struct(expressionCompilerInputBaseFields));

const textExpressionCompilerInputSchema = standardSchema(
  Schema.Struct({
    ...expressionCompilerInputBaseFields,
    channel: literal("text"),
  })
);

const voiceExpressionCompilerInputSchema = standardSchema(
  Schema.Struct({
    ...expressionCompilerInputBaseFields,
    channel: literal("voice"),
  })
);

const uiExpressionCompilerInputSchema = standardSchema(
  Schema.Struct({
    ...expressionCompilerInputBaseFields,
    channel: literal("ui"),
  })
);

const textOpeningModeSchema = standardSchema(literals(["grounding_first", "empathetic_first", "direct_answer_first", "check_in_first"]));

const textBodyModeSchema = standardSchema(literals(["concise", "balanced", "layered"]));

const textClosingModeSchema = standardSchema(literals(["soft_open", "explicit_followup", "gentle_handoff", "supportive_close"]));

const textFollowupModeSchema = standardSchema(literals(["none", "gentle_question", "check_state_first"]));

const textSuggestionModeSchema = standardSchema(literals(["none", "tentative", "direct"]));

const textToolUseModeSchema = standardSchema(literals(["avoid", "available_if_needed", "proactively_offer"]));

const directiveListSchema = array(trimmedString({ min: 1 }));

const compiledTextExpressionSchema = standardSchema(
  Schema.Struct({
    channel: literal("text"),
    openingMode: textOpeningModeSchema,
    bodyMode: textBodyModeSchema,
    closingMode: textClosingModeSchema,
    followupMode: textFollowupModeSchema,
    suggestionMode: textSuggestionModeSchema,
    toolUseMode: textToolUseModeSchema,
    toolPolicy: responseToolPolicySchema,
    toneDirectives: directiveListSchema,
    forbiddenMoves: directiveListSchema,
    renderHints: directiveListSchema,
  })
);

const voiceCadenceModeSchema = standardSchema(literals(["slow_grounded", "steady_warm", "clear_brisk"]));

const voiceAffectModeSchema = standardSchema(literals(["soothing", "warm_neutral", "light_encouraging"]));

const voicePauseDensitySchema = standardSchema(literals(["sparse", "balanced", "supportive"]));

const voiceEmphasisBudgetSchema = standardSchema(literals(["low", "medium"]));

const voiceRepairModeSchema = standardSchema(literals(["none", "gentle_reassurance", "confirm_then_continue"]));

const compiledVoiceExpressionSchema = standardSchema(
  Schema.Struct({
    channel: literal("voice"),
    cadenceMode: voiceCadenceModeSchema,
    affectMode: voiceAffectModeSchema,
    pauseDensity: voicePauseDensitySchema,
    emphasisBudget: voiceEmphasisBudgetSchema,
    repairMode: voiceRepairModeSchema,
    toneDirectives: directiveListSchema,
    forbiddenMoves: directiveListSchema,
    renderHints: directiveListSchema,
  })
);

const uiMessageFrameSchema = standardSchema(literals(["plain_reply", "support_panel", "reflective_prompt", "plan_outline"]));

const uiCtaModeSchema = standardSchema(literals(["none", "soft_actions", "primary_and_secondary"]));

const uiCardDensitySchema = standardSchema(literals(["minimal", "balanced", "rich"]));

const uiAlertStyleSchema = standardSchema(literals(["none", "gentle_notice", "protective_notice"]));

const uiComposerModeSchema = standardSchema(literals(["default", "followup_invite", "guided_checkin"]));

const compiledUiExpressionSchema = standardSchema(
  Schema.Struct({
    channel: literal("ui"),
    messageFrame: uiMessageFrameSchema,
    ctaMode: uiCtaModeSchema,
    cardDensity: uiCardDensitySchema,
    alertStyle: uiAlertStyleSchema,
    composerMode: uiComposerModeSchema,
    toneDirectives: directiveListSchema,
    forbiddenMoves: directiveListSchema,
    renderHints: directiveListSchema,
  })
);

const compiledExpressionSetSchema = standardSchema(
  Schema.Struct({
    text: compiledTextExpressionSchema,
    voice: compiledVoiceExpressionSchema,
    ui: compiledUiExpressionSchema,
  })
);

export {
  compiledExpressionSetSchema,
  compiledTextExpressionSchema,
  compiledUiExpressionSchema,
  compiledVoiceExpressionSchema,
  expressionChannelSchema,
  expressionCompilerInputBaseSchema,
  expressionContextSchema,
  expressionSignalConsumptionModeSchema,
  expressionSignalDriverSchema,
  expressionSignalStrengthBandSchema,
  textBodyModeSchema,
  textClosingModeSchema,
  textExpressionCompilerInputSchema,
  textFollowupModeSchema,
  textOpeningModeSchema,
  textSuggestionModeSchema,
  textToolUseModeSchema,
  uiAlertStyleSchema,
  uiCardDensitySchema,
  uiComposerModeSchema,
  uiCtaModeSchema,
  uiExpressionCompilerInputSchema,
  uiMessageFrameSchema,
  voiceAffectModeSchema,
  voiceCadenceModeSchema,
  voiceEmphasisBudgetSchema,
  voiceExpressionCompilerInputSchema,
  voicePauseDensitySchema,
  voiceRepairModeSchema,
};

export type CompiledExpressionSet = Infer<typeof compiledExpressionSetSchema>;
export type CompiledTextExpression = Infer<typeof compiledTextExpressionSchema>;
export type CompiledUiExpression = Infer<typeof compiledUiExpressionSchema>;
export type CompiledVoiceExpression = Infer<typeof compiledVoiceExpressionSchema>;
export type ExpressionChannel = Infer<typeof expressionChannelSchema>;
export type ExpressionContext = Infer<typeof expressionContextSchema>;
export type ExpressionSignalConsumptionMode = Infer<typeof expressionSignalConsumptionModeSchema>;
export type ExpressionSignalDriver = Infer<typeof expressionSignalDriverSchema>;
export type ExpressionSignalStrengthBand = Infer<typeof expressionSignalStrengthBandSchema>;
export type TextBodyMode = Infer<typeof textBodyModeSchema>;
export type TextClosingMode = Infer<typeof textClosingModeSchema>;
export type TextExpressionCompilerInput = Infer<typeof textExpressionCompilerInputSchema>;
export type TextFollowupMode = Infer<typeof textFollowupModeSchema>;
export type TextOpeningMode = Infer<typeof textOpeningModeSchema>;
export type TextSuggestionMode = Infer<typeof textSuggestionModeSchema>;
export type TextToolUseMode = Infer<typeof textToolUseModeSchema>;
export type UiAlertStyle = Infer<typeof uiAlertStyleSchema>;
export type UiCardDensity = Infer<typeof uiCardDensitySchema>;
export type UiComposerMode = Infer<typeof uiComposerModeSchema>;
export type UiCtaMode = Infer<typeof uiCtaModeSchema>;
export type UiExpressionCompilerInput = Infer<typeof uiExpressionCompilerInputSchema>;
export type UiMessageFrame = Infer<typeof uiMessageFrameSchema>;
export type VoiceAffectMode = Infer<typeof voiceAffectModeSchema>;
export type VoiceCadenceMode = Infer<typeof voiceCadenceModeSchema>;
export type VoiceEmphasisBudget = Infer<typeof voiceEmphasisBudgetSchema>;
export type VoiceExpressionCompilerInput = Infer<typeof voiceExpressionCompilerInputSchema>;
export type VoicePauseDensity = Infer<typeof voicePauseDensitySchema>;
export type VoiceRepairMode = Infer<typeof voiceRepairModeSchema>;
