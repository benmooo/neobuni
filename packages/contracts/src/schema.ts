import { Effect, Schema, type SchemaAST, SchemaGetter, type StandardSchema } from "effect";

export { Schema };

export type DeepMutable<T> =
  T extends ReadonlyMap<infer K, infer V>
    ? Map<DeepMutable<K>, DeepMutable<V>>
    : T extends ReadonlySet<infer U>
      ? Set<DeepMutable<U>>
      : T extends readonly (infer U)[]
        ? DeepMutable<U>[]
        : T extends object
          ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
          : T;

export type Infer<S extends Schema.Top> = DeepMutable<S["Type"]>;
export type Encoded<S extends Schema.Top> = DeepMutable<S["Encoded"]>;

export interface StringOptions {
  readonly max?: number;
  readonly message?: string;
  readonly min?: number;
  readonly pattern?: RegExp;
}

const stringChecks = (options: StringOptions): SchemaAST.Check<string>[] => {
  const checks: SchemaAST.Check<string>[] = [];
  if (options.min !== undefined) {
    checks.push(Schema.isMinLength(options.min, options.message ? { message: options.message } : undefined));
  }
  if (options.max !== undefined) {
    checks.push(Schema.isMaxLength(options.max, options.message ? { message: options.message } : undefined));
  }
  if (options.pattern !== undefined) {
    checks.push(Schema.isPattern(options.pattern, options.message ? { message: options.message } : undefined));
  }
  return checks;
};

export const trimmedString = (options: StringOptions = {}) => {
  const checks = stringChecks(options);
  const [first, ...rest] = checks;
  return first === undefined ? Schema.Trim : Schema.Trim.check(first, ...rest);
};

export const boundedString = (options: StringOptions = {}) => {
  const checks = stringChecks(options);
  const [first, ...rest] = checks;
  return first === undefined ? Schema.String : Schema.String.check(first, ...rest);
};

export const regexString = (pattern: RegExp, message?: string) => Schema.String.check(Schema.isPattern(pattern, message ? { message } : undefined));

export const isoDateTimeString = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/, { message: "Expected an ISO 8601 date-time" })
);

export const urlString = Schema.String.check(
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

export const defaulted = <S extends Schema.Top>(schema: S, value: S["Type"]) => schema.pipe(Schema.withDecodingDefault(Effect.succeed(value)));

export const nullable = <S extends Schema.Top>(schema: S) => Schema.NullOr(schema);

export const optional = <S extends Schema.Top>(schema: S) => Schema.optional(schema);

export const nullableOptional = <S extends Schema.Top>(schema: S) => Schema.optional(Schema.NullOr(schema));

export const literal = <const L extends SchemaAST.LiteralValue>(value: L) => Schema.Literal(value);

export const literals = <const L extends readonly SchemaAST.LiteralValue[]>(values: L) => Schema.Literals(values);

export const array = <S extends Schema.Top>(schema: S, options: { readonly min?: number; readonly max?: number } = {}) => {
  const base = Schema.Array(schema);
  const checks: SchemaAST.Check<readonly S["Type"][]>[] = [];
  if (options.min !== undefined) {
    checks.push(Schema.isMinLength(options.min));
  }
  if (options.max !== undefined) {
    checks.push(Schema.isMaxLength(options.max));
  }
  const [first, ...rest] = checks;
  return first === undefined ? base : base.check(first, ...rest);
};

export const record = <S extends Schema.Top>(value: S) => Schema.Record(Schema.String, value);

export const union = <const Members extends readonly Schema.Top[]>(members: Members) => Schema.Union(members);

export const refine = <S extends Schema.Top>(schema: S, predicate: (value: S["Type"]) => boolean, message = "Invalid value") =>
  schema.check(Schema.makeFilter((value: S["Type"]) => (predicate(value) ? undefined : message)));

export const refineWithIssues = <S extends Schema.Top>(schema: S, predicate: (value: S["Type"]) => Schema.FilterOutput) =>
  schema.check(Schema.makeFilter(predicate));

export const enumValues = <const L extends readonly SchemaAST.LiteralValue[]>(values: L) => Schema.Literals(values);

export const passthrough = <const Fields extends Schema.Struct.Fields>(fields: Fields) =>
  Schema.StructWithRest(Schema.Struct(fields), [Schema.Record(Schema.String, Schema.Unknown)]);

export const transform = <S extends Schema.Top, To extends Schema.Top>(
  schema: S,
  to: To,
  decode: (value: S["Type"]) => To["Type"],
  encode: (value: To["Type"]) => S["Type"]
) =>
  schema.pipe(
    Schema.decodeTo(to, {
      decode: SchemaGetter.transform(decode),
      encode: SchemaGetter.transform(encode),
    })
  );

export const standardSchema = <S extends Schema.Top>(
  schema: S
): S & StandardSchema.StandardSchemaV1<S["Encoded"], S["Type"]> & StandardSchema.StandardJSONSchemaV1<S["Encoded"], S["Type"]> => {
  const decoder = schema as unknown as Schema.ConstraintDecoder<unknown>;
  Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(decoder));
  return schema as S & StandardSchema.StandardSchemaV1<S["Encoded"], S["Type"]> & StandardSchema.StandardJSONSchemaV1<S["Encoded"], S["Type"]>;
};

export const parseSchema = <S extends Schema.Top>(schema: S, value: unknown): Infer<S> =>
  Schema.decodeUnknownSync(schema as unknown as Schema.ConstraintDecoder<unknown>)(value) as Infer<S>;

export const safeParseSchema = <S extends Schema.Top>(schema: S, value: unknown) =>
  Schema.decodeUnknownResult(schema as unknown as Schema.ConstraintDecoder<unknown>)(value);
