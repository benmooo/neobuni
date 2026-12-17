import { Schema } from "effect";
import { isoDateTimeSchema } from "../common/base";

const serverEventSchema = Schema.Struct({
  id: Schema.String,
  type: Schema.String,
  payload: Schema.Record(Schema.String, Schema.Unknown),
  createdAt: isoDateTimeSchema,
});

export { serverEventSchema };
