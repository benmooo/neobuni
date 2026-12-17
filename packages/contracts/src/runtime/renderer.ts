import { array, type Infer, literal, literals, nullable, Schema, standardSchema, trimmedString } from "../schema";

const voiceStylePresetSchema = standardSchema(literals(["calm_grounded", "warm_supportive", "clear_guiding"]));

const voiceBoundaryModeSchema = standardSchema(literals(["soft", "steady"]));

const voiceRenderSpecSchema = standardSchema(
  Schema.Struct({
    channel: literal("voice"),
    stylePreset: voiceStylePresetSchema,
    speakingRate: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0.85), Schema.isLessThanOrEqualTo(1.1)),
    pauseMs: Schema.Int.check(Schema.isGreaterThanOrEqualTo(120), Schema.isLessThanOrEqualTo(600)),
    boundaryMode: voiceBoundaryModeSchema,
    repairPreface: nullable(trimmedString({ min: 1 })),
  })
);

const uiBubbleVariantSchema = standardSchema(literals(["default", "support", "reflection", "plan"]));

const uiAlertToneSchema = standardSchema(literals(["none", "gentle", "protective"]));

const uiSuggestedActionSchema = standardSchema(
  Schema.Struct({
    id: trimmedString({ min: 1 }),
    label: trimmedString({ min: 1, max: 48 }),
    prompt: trimmedString({ min: 1, max: 200 }),
  })
);

const uiRenderSpecSchema = standardSchema(
  Schema.Struct({
    channel: literal("ui"),
    bubbleVariant: uiBubbleVariantSchema,
    alertTone: uiAlertToneSchema,
    alertTitle: nullable(trimmedString({ min: 1 })),
    alertBody: nullable(trimmedString({ min: 1 })),
    composerPlaceholder: trimmedString({ min: 1, max: 120 }),
    suggestedActions: array(uiSuggestedActionSchema, { max: 3 }),
  })
);

const rendererStateSchema = standardSchema(
  Schema.Struct({
    voice: voiceRenderSpecSchema,
    ui: uiRenderSpecSchema,
  })
);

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

export type RendererState = Infer<typeof rendererStateSchema>;
export type UiAlertTone = Infer<typeof uiAlertToneSchema>;
export type UiBubbleVariant = Infer<typeof uiBubbleVariantSchema>;
export type UiRenderSpec = Infer<typeof uiRenderSpecSchema>;
export type UiSuggestedAction = Infer<typeof uiSuggestedActionSchema>;
export type VoiceBoundaryMode = Infer<typeof voiceBoundaryModeSchema>;
export type VoiceRenderSpec = Infer<typeof voiceRenderSpecSchema>;
export type VoiceStylePreset = Infer<typeof voiceStylePresetSchema>;
