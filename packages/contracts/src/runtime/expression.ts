import { Schema } from "effect";
import { workingMemoryFocusSchema } from "../cognition-layer/memory-system";
import { stanceSchema } from "../core-layer/soul";

import { responseSpecSchema, responseToolPolicySchema } from "./response";

const expressionChannelSchema = Schema.Literals(["text", "voice", "ui"]);

const expressionSignalStrengthBandSchema = Schema.Literals(["weak", "medium", "strong"]);

const expressionSignalConsumptionModeSchema = Schema.Literals(["observe", "context_hint", "decision_input"]);

const expressionSignalDriverSchema = Schema.Struct({
  kind: Schema.Trim.check(Schema.isMinLength(1)),
  score: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  strengthBand: expressionSignalStrengthBandSchema,
  consumptionMode: expressionSignalConsumptionModeSchema,
});

const loadLevelSchema = Schema.Literals(["low", "medium", "high"]);

const expressionContextSchema = Schema.Struct({
  userIntent: Schema.NullOr(Schema.Literals(["support", "reflection", "planning", "connection"])),
  emotionalLoad: loadLevelSchema,
  vulnerability: loadLevelSchema,
  protectiveLevel: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(3)),
  primaryStance: stanceSchema,
  workingMemoryFocus: workingMemoryFocusSchema,
});

const expressionCompilerInputBaseFields = {
  responseSpec: responseSpecSchema,
  context: expressionContextSchema,
  signalDrivers: Schema.Array(expressionSignalDriverSchema).check(Schema.isMaxLength(5)),
} satisfies Schema.Struct.Fields;

const expressionCompilerInputBaseSchema = Schema.Struct(expressionCompilerInputBaseFields);

const textExpressionCompilerInputSchema = Schema.Struct({
  ...expressionCompilerInputBaseFields,
  channel: Schema.Literal("text"),
});

const voiceExpressionCompilerInputSchema = Schema.Struct({
  ...expressionCompilerInputBaseFields,
  channel: Schema.Literal("voice"),
});

const uiExpressionCompilerInputSchema = Schema.Struct({
  ...expressionCompilerInputBaseFields,
  channel: Schema.Literal("ui"),
});

const textOpeningModeSchema = Schema.Literals(["grounding_first", "empathetic_first", "direct_answer_first", "check_in_first"]);

const textBodyModeSchema = Schema.Literals(["concise", "balanced", "layered"]);

const textClosingModeSchema = Schema.Literals(["soft_open", "explicit_followup", "gentle_handoff", "supportive_close"]);

const textFollowupModeSchema = Schema.Literals(["none", "gentle_question", "check_state_first"]);

const textSuggestionModeSchema = Schema.Literals(["none", "tentative", "direct"]);

const textToolUseModeSchema = Schema.Literals(["avoid", "available_if_needed", "proactively_offer"]);

const directiveListSchema = Schema.Array(Schema.Trim.check(Schema.isMinLength(1)));

const compiledTextExpressionSchema = Schema.Struct({
  channel: Schema.Literal("text"),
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
});

const voiceCadenceModeSchema = Schema.Literals(["slow_grounded", "steady_warm", "clear_brisk"]);

const voiceAffectModeSchema = Schema.Literals(["soothing", "warm_neutral", "light_encouraging"]);

const voicePauseDensitySchema = Schema.Literals(["sparse", "balanced", "supportive"]);

const voiceEmphasisBudgetSchema = Schema.Literals(["low", "medium"]);

const voiceRepairModeSchema = Schema.Literals(["none", "gentle_reassurance", "confirm_then_continue"]);

const compiledVoiceExpressionSchema = Schema.Struct({
  channel: Schema.Literal("voice"),
  cadenceMode: voiceCadenceModeSchema,
  affectMode: voiceAffectModeSchema,
  pauseDensity: voicePauseDensitySchema,
  emphasisBudget: voiceEmphasisBudgetSchema,
  repairMode: voiceRepairModeSchema,
  toneDirectives: directiveListSchema,
  forbiddenMoves: directiveListSchema,
  renderHints: directiveListSchema,
});

const uiMessageFrameSchema = Schema.Literals(["plain_reply", "support_panel", "reflective_prompt", "plan_outline"]);

const uiCtaModeSchema = Schema.Literals(["none", "soft_actions", "primary_and_secondary"]);

const uiCardDensitySchema = Schema.Literals(["minimal", "balanced", "rich"]);

const uiAlertStyleSchema = Schema.Literals(["none", "gentle_notice", "protective_notice"]);

const uiComposerModeSchema = Schema.Literals(["default", "followup_invite", "guided_checkin"]);

const compiledUiExpressionSchema = Schema.Struct({
  channel: Schema.Literal("ui"),
  messageFrame: uiMessageFrameSchema,
  ctaMode: uiCtaModeSchema,
  cardDensity: uiCardDensitySchema,
  alertStyle: uiAlertStyleSchema,
  composerMode: uiComposerModeSchema,
  toneDirectives: directiveListSchema,
  forbiddenMoves: directiveListSchema,
  renderHints: directiveListSchema,
});

const compiledExpressionSetSchema = Schema.Struct({
  text: compiledTextExpressionSchema,
  voice: compiledVoiceExpressionSchema,
  ui: compiledUiExpressionSchema,
});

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

export type CompiledExpressionSet = typeof compiledExpressionSetSchema.Type;
export type CompiledTextExpression = typeof compiledTextExpressionSchema.Type;
export type CompiledUiExpression = typeof compiledUiExpressionSchema.Type;
export type CompiledVoiceExpression = typeof compiledVoiceExpressionSchema.Type;
export type ExpressionChannel = typeof expressionChannelSchema.Type;
export type ExpressionContext = typeof expressionContextSchema.Type;
export type ExpressionSignalConsumptionMode = typeof expressionSignalConsumptionModeSchema.Type;
export type ExpressionSignalDriver = typeof expressionSignalDriverSchema.Type;
export type ExpressionSignalStrengthBand = typeof expressionSignalStrengthBandSchema.Type;
export type TextBodyMode = typeof textBodyModeSchema.Type;
export type TextClosingMode = typeof textClosingModeSchema.Type;
export type TextExpressionCompilerInput = typeof textExpressionCompilerInputSchema.Type;
export type TextFollowupMode = typeof textFollowupModeSchema.Type;
export type TextOpeningMode = typeof textOpeningModeSchema.Type;
export type TextSuggestionMode = typeof textSuggestionModeSchema.Type;
export type TextToolUseMode = typeof textToolUseModeSchema.Type;
export type UiAlertStyle = typeof uiAlertStyleSchema.Type;
export type UiCardDensity = typeof uiCardDensitySchema.Type;
export type UiComposerMode = typeof uiComposerModeSchema.Type;
export type UiCtaMode = typeof uiCtaModeSchema.Type;
export type UiExpressionCompilerInput = typeof uiExpressionCompilerInputSchema.Type;
export type UiMessageFrame = typeof uiMessageFrameSchema.Type;
export type VoiceAffectMode = typeof voiceAffectModeSchema.Type;
export type VoiceCadenceMode = typeof voiceCadenceModeSchema.Type;
export type VoiceEmphasisBudget = typeof voiceEmphasisBudgetSchema.Type;
export type VoiceExpressionCompilerInput = typeof voiceExpressionCompilerInputSchema.Type;
export type VoicePauseDensity = typeof voicePauseDensitySchema.Type;
export type VoiceRepairMode = typeof voiceRepairModeSchema.Type;
