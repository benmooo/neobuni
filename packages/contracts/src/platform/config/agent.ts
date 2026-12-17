import { defaulted, isoDateTimeString, nullable, refine, Schema, standardSchema, trimmedString } from "../../schema";

const isHttpUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

const avatarUriSchema = refine(
  defaulted(trimmedString({ max: 1_000_000 }), ""),
  (value) => value.length === 0 || value.startsWith("data:image/") || isHttpUrl(value),
  "Avatar URI must be empty, an http(s) URL, or a data:image URI."
);

const agentConfigInputFields = {
  aiName: trimmedString({ min: 1, max: 80 }),
  avatarUri: avatarUriSchema,
  userName: trimmedString({ min: 1, max: 80 }),
  userPersona: defaulted(trimmedString({ max: 6000 }), ""),
} satisfies Schema.Struct.Fields;

const agentConfigInputSchema = standardSchema(Schema.Struct(agentConfigInputFields));

const agentConfigSchema = standardSchema(
  Schema.Struct({
    ...agentConfigInputFields,
    id: Schema.String,
    profileId: Schema.String,
    soulConfigId: nullable(Schema.String),
    createdAt: isoDateTimeString,
    updatedAt: isoDateTimeString,
  })
);

export { agentConfigInputSchema, agentConfigSchema };
