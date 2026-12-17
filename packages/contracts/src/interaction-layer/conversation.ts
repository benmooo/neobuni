import { defaulted, isoDateTimeString, literals, Schema, standardSchema, trimmedString } from "../schema";

const conversationCreateFields = {
  title: trimmedString({ min: 1, max: 120 }),
  modelKey: defaulted(trimmedString({ min: 1, max: 120 }), "default"),
} satisfies Schema.Struct.Fields;

const conversationCreateSchema = standardSchema(Schema.Struct(conversationCreateFields));

const conversationSchema = standardSchema(
  Schema.Struct({
    ...conversationCreateFields,
    id: Schema.String,
    profileId: Schema.String,
    hidden: defaulted(Schema.Boolean, false),
    status: defaulted(literals(["active", "archived"]), "active"),
    createdAt: isoDateTimeString,
    updatedAt: isoDateTimeString,
  })
);

const conversationUpdateSchema = standardSchema(
  Schema.Struct({
    title: trimmedString({ min: 1, max: 120 }),
  })
);

export { conversationCreateSchema, conversationSchema, conversationUpdateSchema };
