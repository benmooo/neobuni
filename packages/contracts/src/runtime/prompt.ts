import { array, type Infer, literals, nullable, Schema, standardSchema, trimmedString } from "../schema";

import { compiledExpressionSetSchema } from "./expression";

const promptSectionKeySchema = standardSchema(
  literals(["identity", "soul_runtime", "text_expression", "tool_semantics", "goal_context", "working_memory", "background_memories"])
);

const promptSectionSchema = standardSchema(
  Schema.Struct({
    key: promptSectionKeySchema,
    title: trimmedString({ min: 1 }),
    body: trimmedString({ min: 1 }),
  })
);

const providerPromptPacketSchema = standardSchema(
  Schema.Struct({
    systemPrompt: trimmedString({ min: 1 }),
    sections: array(promptSectionSchema, { min: 1 }),
    compiledExpression: nullable(compiledExpressionSetSchema),
  })
);

export { promptSectionKeySchema, promptSectionSchema, providerPromptPacketSchema };

export type PromptSection = Infer<typeof promptSectionSchema>;
export type PromptSectionKey = Infer<typeof promptSectionKeySchema>;
export type ProviderPromptPacket = Infer<typeof providerPromptPacketSchema>;
