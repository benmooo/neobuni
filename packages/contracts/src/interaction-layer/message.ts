import { defaulted, isoDateTimeString, literals, nullableOptional, record, Schema, standardSchema, trimmedString } from "../schema";

const messageRoleSchema = standardSchema(literals(["system", "user", "assistant", "tool"]));
const messageKindSchema = standardSchema(literals(["text", "generated", "event", "tool_result"]));

const messageCreateFields = {
  role: messageRoleSchema,
  kind: defaulted(messageKindSchema, "text"),
  content: trimmedString({ min: 1, max: 20_000 }),
  metadata: defaulted(record(Schema.Unknown), {}),
} satisfies Schema.Struct.Fields;

const messageCreateSchema = standardSchema(Schema.Struct(messageCreateFields));

const messageUpdateSchema = standardSchema(
  Schema.Struct({
    content: trimmedString({ min: 1, max: 20_000 }),
    metadata: defaulted(record(Schema.Unknown), {}),
  })
);

const messageSchema = standardSchema(
  Schema.Struct({
    ...messageCreateFields,
    id: Schema.String,
    conversationId: Schema.String,
    turnId: nullableOptional(Schema.String),
    createdAt: isoDateTimeString,
  })
);

export { messageCreateSchema, messageKindSchema, messageRoleSchema, messageSchema, messageUpdateSchema };
