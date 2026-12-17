import { isoDateTimeString, record, Schema, standardSchema } from "../../schema";

const eventSchema = standardSchema(
  Schema.Struct({
    id: Schema.String,
    profileId: Schema.String,
    type: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
    payload: record(Schema.Unknown),
    createdAt: isoDateTimeString,
  })
);

export { eventSchema };
