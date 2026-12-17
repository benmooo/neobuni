import { isoDateTimeString, record, Schema, standardSchema } from "../../schema";

const serverEventSchema = standardSchema(
  Schema.Struct({
    id: Schema.String,
    type: Schema.String,
    payload: record(Schema.Unknown),
    createdAt: isoDateTimeString,
  })
);

export { serverEventSchema };
