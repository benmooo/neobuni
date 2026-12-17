import { Schema } from "effect";

import { compiledExpressionSetSchema } from "./expression";

const promptSectionKeySchema = Schema.Literals([
  "identity",
  "soul_runtime",
  "text_expression",
  "tool_semantics",
  "goal_context",
  "working_memory",
  "background_memories",
]);

const promptSectionSchema = Schema.Struct({
  key: promptSectionKeySchema,
  title: Schema.Trim.check(Schema.isMinLength(1)),
  body: Schema.Trim.check(Schema.isMinLength(1)),
});

const providerPromptPacketSchema = Schema.Struct({
  systemPrompt: Schema.Trim.check(Schema.isMinLength(1)),
  sections: Schema.Array(promptSectionSchema).check(Schema.isMinLength(1)),
  compiledExpression: Schema.NullOr(compiledExpressionSetSchema),
});

export { promptSectionKeySchema, promptSectionSchema, providerPromptPacketSchema };

export type PromptSection = typeof promptSectionSchema.Type;
export type PromptSectionKey = typeof promptSectionKeySchema.Type;
export type ProviderPromptPacket = typeof providerPromptPacketSchema.Type;
