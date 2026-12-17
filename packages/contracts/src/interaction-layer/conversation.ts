import { Effect, Schema } from "effect";
import { isoDateTimeSchema } from "../platform/common/base";

const conversationCreateFields = {
  title: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
  modelKey: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)).pipe(Schema.withDecodingDefault(Effect.succeed("default"))),
} satisfies Schema.Struct.Fields;

const conversationCreateSchema = Schema.Struct(conversationCreateFields);

const conversationSchema = Schema.Struct({
  ...conversationCreateFields,
  id: Schema.String,
  profileId: Schema.String,
  hidden: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  status: Schema.Literals(["active", "archived"]).pipe(Schema.withDecodingDefault(Effect.succeed("active"))),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});

const conversationUpdateSchema = Schema.Struct({
  title: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
});

export { conversationCreateSchema, conversationSchema, conversationUpdateSchema };
