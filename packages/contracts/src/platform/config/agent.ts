import { Effect, Schema } from "effect";
import { isoDateTimeSchema } from "../common/base";

const isHttpUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

const avatarUriSchema = Schema.Trim.check(Schema.isMaxLength(1_000_000))
  .pipe(Schema.withDecodingDefault(Effect.succeed("")))
  .check(
    Schema.makeFilter((value) =>
      value.length === 0 || value.startsWith("data:image/") || isHttpUrl(value) ? undefined : "Avatar URI must be empty, an http(s) URL, or a data:image URI."
    )
  );

const agentConfigInputFields = {
  aiName: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
  avatarUri: avatarUriSchema,
  userName: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
  userPersona: Schema.Trim.check(Schema.isMaxLength(6000)).pipe(Schema.withDecodingDefault(Effect.succeed(""))),
} satisfies Schema.Struct.Fields;

const agentConfigInputSchema = Schema.Struct(agentConfigInputFields);

const agentConfigSchema = Schema.Struct({
  ...agentConfigInputFields,
  id: Schema.String,
  profileId: Schema.String,
  soulConfigId: Schema.NullOr(Schema.String),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});

export { agentConfigInputSchema, agentConfigSchema };
