import { Schema } from "effect";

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

const timezoneSchema = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(80)).check(
  Schema.makeFilter((value: string) => (isValidTimeZone(value) ? undefined : "Timezone must be a valid IANA timezone."))
);

const profileSchema = Schema.Struct({
  id: Schema.String,
  ownerUserId: Schema.NullOr(Schema.String),
  name: Schema.String,
  kind: Schema.String,
  timezone: Schema.NullOr(timezoneSchema),
  archivedAt: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  updatedAt: Schema.String,
});

const profileUpdateInputSchema = Schema.Struct({
  timezone: Schema.NullOr(timezoneSchema),
});

export type Profile = typeof profileSchema.Type;
export type ProfileUpdateInput = typeof profileUpdateInputSchema.Type;

export { profileSchema, profileUpdateInputSchema, timezoneSchema };
