import { idSchema, isoDateTimeSchema } from "@neobuni/contracts";
import { Option, Schema } from "effect";

export { idSchema, isoDateTimeSchema };

export const jsonRecordSchema = Schema.Record(Schema.String, Schema.Unknown);
export const nullableJsonRecordSchema = Schema.NullOr(jsonRecordSchema);
export const jsonStringArraySchema = Schema.mutable(Schema.Array(Schema.String));
export const externalConversationScopeTypeSchema = Schema.Literals(["guild_channel", "telegram_chat"]);
export const providerSlotSchema = Schema.Literals(["chat", "memory_embedding", "memory_reasoning", "web_search"]);

export const decodeValue = <S extends Schema.ConstraintDecoder<unknown>>(schema: S, value: unknown): S["Type"] => Schema.decodeUnknownSync(schema)(value);

export const parseJson = <S extends Schema.ConstraintDecoder<unknown>>(schema: S, value: string | null | undefined, fallback: S["Type"]): S["Type"] => {
  if (value === null || value === undefined || value.length === 0) {
    return fallback;
  }
  return Option.getOrElse(Schema.decodeUnknownOption(Schema.fromJsonString(schema))(value), () => fallback);
};

export const encodeJson = <S extends Schema.ConstraintEncoder<unknown>>(schema: S, value: unknown): string =>
  Schema.encodeUnknownSync(Schema.fromJsonString(schema))(value);
