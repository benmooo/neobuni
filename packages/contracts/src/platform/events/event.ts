import { Schema } from "effect";
import { isoDateTimeSchema } from "../common/base";

const eventSchema = Schema.Struct({
  id: Schema.String,
  profileId: Schema.String,
  type: Schema.NonEmptyString.check(Schema.isMaxLength(120)),
  payload: Schema.Record(Schema.String, Schema.Unknown),
  createdAt: isoDateTimeSchema,
});

export { eventSchema };
