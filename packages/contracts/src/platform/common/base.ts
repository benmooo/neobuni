import { boundedString, isoDateTimeString, standardSchema } from "../../schema";

const idSchema = standardSchema(boundedString({ min: 1 }));
const isoDateTimeSchema = standardSchema(isoDateTimeString);

export { idSchema, isoDateTimeSchema };
