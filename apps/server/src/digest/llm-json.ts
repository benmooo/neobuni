import { Option, Schema } from "effect";

const stripFence = (text: string) =>
  text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");

const decodeWith = <S extends Schema.Top>(schema: S, text: string): Option.Option<S["Type"]> =>
  Schema.decodeUnknownOption(Schema.fromJsonString(schema) as unknown as Schema.ConstraintDecoder<unknown>)(text) as Option.Option<S["Type"]>;

const decodeModelJson = <S extends Schema.Top>(schema: S, text: string): Option.Option<S["Type"]> => {
  const trimmed = stripFence(text);
  const direct = decodeWith(schema, trimmed);
  if (Option.isSome(direct)) {
    return direct;
  }
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  return start === -1 || end <= start ? Option.none() : decodeWith(schema, trimmed.slice(start, end + 1));
};

const parseJsonValue = (text: string): unknown | null => {
  const decoded = decodeModelJson(Schema.Unknown, text);
  return Option.isSome(decoded) ? decoded.value : null;
};

export { decodeModelJson, parseJsonValue };
