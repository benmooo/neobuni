import { Schema } from "effect";

const idSchema = Schema.NonEmptyString;
const isoDateTimeSchema = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/, {
    message: "Expected an ISO 8601 date-time",
  })
);
const urlSchema = Schema.String.check(
  Schema.makeFilter(
    (value: string) => {
      try {
        return new URL(value).href.length > 0;
      } catch {
        return false;
      }
    },
    { message: "Expected a valid URL" }
  )
);

export { idSchema, isoDateTimeSchema, urlSchema };
