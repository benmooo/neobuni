import { Schema } from "effect";

const chatForwardedPropsSchema = Schema.StructWithRest(
  Schema.Struct({
    conversationId: Schema.optional(Schema.Trim.check(Schema.isMinLength(1))),
    timezone: Schema.optional(Schema.Trim.check(Schema.isMinLength(1))),
  }),
  [Schema.Record(Schema.String, Schema.Unknown)]
);

type ChatForwardedProps = typeof chatForwardedPropsSchema.Type;

export type { ChatForwardedProps };
export { chatForwardedPropsSchema };
