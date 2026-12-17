import { Schema } from "effect";

const voiceStylePresetSchema = Schema.Literals(["calm_grounded", "warm_supportive", "clear_guiding"]);

const voiceBoundaryModeSchema = Schema.Literals(["soft", "steady"]);

const voiceRenderSpecSchema = Schema.Struct({
  channel: Schema.Literal("voice"),
  stylePreset: voiceStylePresetSchema,
  speakingRate: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0.85), Schema.isLessThanOrEqualTo(1.1)),
  pauseMs: Schema.Int.check(Schema.isGreaterThanOrEqualTo(120), Schema.isLessThanOrEqualTo(600)),
  boundaryMode: voiceBoundaryModeSchema,
  repairPreface: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
});

const uiBubbleVariantSchema = Schema.Literals(["default", "support", "reflection", "plan"]);

const uiAlertToneSchema = Schema.Literals(["none", "gentle", "protective"]);

const uiSuggestedActionSchema = Schema.Struct({
  id: Schema.Trim.check(Schema.isMinLength(1)),
  label: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(48)),
  prompt: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
});

const uiRenderSpecSchema = Schema.Struct({
  channel: Schema.Literal("ui"),
  bubbleVariant: uiBubbleVariantSchema,
  alertTone: uiAlertToneSchema,
  alertTitle: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
  alertBody: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
  composerPlaceholder: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  suggestedActions: Schema.Array(uiSuggestedActionSchema).check(Schema.isMaxLength(3)),
});

const rendererStateSchema = Schema.Struct({
  voice: voiceRenderSpecSchema,
  ui: uiRenderSpecSchema,
});

export {
  rendererStateSchema,
  uiAlertToneSchema,
  uiBubbleVariantSchema,
  uiRenderSpecSchema,
  uiSuggestedActionSchema,
  voiceBoundaryModeSchema,
  voiceRenderSpecSchema,
  voiceStylePresetSchema,
};

export type RendererState = typeof rendererStateSchema.Type;
export type UiAlertTone = typeof uiAlertToneSchema.Type;
export type UiBubbleVariant = typeof uiBubbleVariantSchema.Type;
export type UiRenderSpec = typeof uiRenderSpecSchema.Type;
export type UiSuggestedAction = typeof uiSuggestedActionSchema.Type;
export type VoiceBoundaryMode = typeof voiceBoundaryModeSchema.Type;
export type VoiceRenderSpec = typeof voiceRenderSpecSchema.Type;
export type VoiceStylePreset = typeof voiceStylePresetSchema.Type;
