import { Effect, Schema } from "effect";
import { isoDateTimeSchema } from "../platform/common/base";

const messageRoleSchema = Schema.Literals(["system", "user", "assistant", "tool"]);
const messageKindSchema = Schema.Literals(["text", "generated", "event", "tool_result"]);

const messageCreateFields = {
  role: messageRoleSchema,
  kind: messageKindSchema.pipe(Schema.withDecodingDefault(Effect.succeed("text"))),
  content: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(20_000)),
  metadata: Schema.Record(Schema.String, Schema.Unknown).pipe(Schema.withDecodingDefault(Effect.succeed({}))),
} satisfies Schema.Struct.Fields;

const messageCreateSchema = Schema.Struct(messageCreateFields);

const messageUpdateSchema = Schema.Struct({
  content: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(20_000)),
  metadata: Schema.Record(Schema.String, Schema.Unknown).pipe(Schema.withDecodingDefault(Effect.succeed({}))),
});

const messageSchema = Schema.Struct({
  ...messageCreateFields,
  id: Schema.String,
  conversationId: Schema.String,
  turnId: Schema.optional(Schema.NullOr(Schema.String)),
  createdAt: isoDateTimeSchema,
});

export { messageCreateSchema, messageKindSchema, messageRoleSchema, messageSchema, messageUpdateSchema };
