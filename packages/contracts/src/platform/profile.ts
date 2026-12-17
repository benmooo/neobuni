import { type Infer, nullable, Schema, standardSchema, trimmedString } from "../schema";

const isValidTimeZone = (value: string) => {
  try {
    new Intl.DateTimeFormat("en-US", {
      timeZone: value,
    }).format(new Date());
    return true;
  } catch {
    return false;
  }
};

const timezoneSchema = standardSchema(
  trimmedString({ min: 1, max: 80 }).check(
    Schema.makeFilter((value: string) => (isValidTimeZone(value) ? undefined : "Timezone must be a valid IANA timezone."))
  )
);

const profileSchema = standardSchema(
  Schema.Struct({
    id: Schema.String,
    ownerUserId: nullable(Schema.String),
    name: Schema.String,
    kind: Schema.String,
    timezone: nullable(timezoneSchema),
    archivedAt: nullable(Schema.String),
    createdAt: Schema.String,
    updatedAt: Schema.String,
  })
);

const profileUpdateInputSchema = standardSchema(
  Schema.Struct({
    timezone: nullable(timezoneSchema),
  })
);

export type Profile = Infer<typeof profileSchema>;
export type ProfileUpdateInput = Infer<typeof profileUpdateInputSchema>;

export { profileSchema, profileUpdateInputSchema, timezoneSchema };
