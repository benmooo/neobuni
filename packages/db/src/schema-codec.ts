import type { DeepMutable } from "@neobuni/contracts";
import { idSchema, isoDateTimeSchema } from "@neobuni/contracts";
import { Option, Schema } from "effect";

export { idSchema, isoDateTimeSchema };

export const arrayOf = <S extends Schema.Constraint>(schema: S) => Schema.mutable(Schema.Array(schema));

export const jsonRecordSchema = Schema.Record(Schema.String, Schema.Unknown);
export const nullableJsonRecordSchema = Schema.NullOr(jsonRecordSchema);
export const jsonStringArraySchema = arrayOf(Schema.String);
export const jsonUnknownArraySchema = arrayOf(Schema.Unknown);
export const externalConversationScopeTypeSchema = Schema.Literals(["guild_channel", "telegram_chat"]);
export const providerSlotSchema = Schema.Literals(["chat", "memory_embedding", "memory_reasoning", "web_search"]);

export const decodeValue = <S extends Schema.ConstraintDecoder<unknown>>(schema: S, value: unknown): DeepMutable<S["Type"]> =>
  Schema.decodeUnknownSync(schema)(value) as DeepMutable<S["Type"]>;

export const decodeWithFallback = <S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  value: unknown,
  fallback: DeepMutable<S["Type"]>
): DeepMutable<S["Type"]> => Option.getOrElse(Schema.decodeUnknownOption(schema)(value) as Option.Option<DeepMutable<S["Type"]>>, () => fallback);

export const parseJson = <S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  value: string | null | undefined,
  fallback: DeepMutable<S["Type"]>
): DeepMutable<S["Type"]> => {
  if (value === null || value === undefined || value.length === 0) {
    return fallback;
  }
  try {
    return decodeWithFallback(schema, JSON.parse(value), fallback);
  } catch {
    return fallback;
  }
};

export const encodeJson = <S extends Schema.ConstraintEncoder<unknown>>(schema: S, value: unknown): string =>
  JSON.stringify(Schema.encodeUnknownSync(schema)(value));
