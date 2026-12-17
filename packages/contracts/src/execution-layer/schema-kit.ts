export { toolDefinition as tool } from "@tanstack/ai";

import { Schema, type SchemaAST, SchemaGetter } from "effect";
import { idSchema, isoDateTimeSchema } from "../platform/common/base";
import * as base from "../schema";

export type { Infer } from "../schema";
export { Schema, SchemaGetter };
export const literal = base.literal;
export const passthrough = base.passthrough;
export const transform = base.transform;
export const union = base.union;
export const std = base.standardSchema;
export const t = (max?: number, min = 1) => base.trimmedString(max === undefined ? { min } : { min, max });
export const up = (max: number) => base.trimmedString({ max });
export const plain = (max?: number, min = 1) => base.boundedString(max === undefined ? { min } : { min, max });
export const pu = (max: number) => base.boundedString({ max });
export const list = base.array;
export const opt = base.optional;
export const nul = base.nullable;
export const optNul = base.nullableOptional;
export const dflt = base.defaulted;
export const str = Schema.String;
export const bool = Schema.Boolean;
export const unk = Schema.Unknown;
export const number = Schema.Finite;
export const iso = isoDateTimeSchema;
export const id = idSchema;
export const url = base.urlString;
export const dict = base.record(Schema.Unknown);
export const struct = <const F extends Schema.Struct.Fields>(fields: F) => base.standardSchema(Schema.Struct(fields));
export const refined = <const F extends Schema.Struct.Fields>(fields: F, predicate: (value: Schema.Struct<F>["Type"]) => boolean, message?: string) =>
  base.standardSchema(base.refine(Schema.Struct(fields), predicate, message));
export const issues = <const F extends Schema.Struct.Fields>(fields: F, predicate: (value: Schema.Struct<F>["Type"]) => Schema.FilterOutput) =>
  base.standardSchema(base.refineWithIssues(Schema.Struct(fields), predicate));
export const enums = <const L extends readonly SchemaAST.LiteralValue[]>(values: L) => base.standardSchema(base.literals(values));
type CsvUnion<S extends string> = S extends `${infer H},${infer T}` ? H | CsvUnion<T> : S;
export const csv = <const S extends string>(input: S) => {
  const values = input.split(",") as readonly SchemaAST.LiteralValue[];
  return base.standardSchema(base.literals(values)) as unknown as ReturnType<typeof base.standardSchema<Schema.Codec<CsvUnion<S>, CsvUnion<S>, never, never>>>;
};
export const one = <const L extends SchemaAST.LiteralValue>(value: L) => base.standardSchema(base.literal(value));
export const rx = (regex: RegExp, message?: string) => base.standardSchema(base.regexString(regex, message));
export const int = (min: number, max?: number) =>
  max === undefined
    ? Schema.Int.check(Schema.isGreaterThanOrEqualTo(min))
    : Schema.Int.check(Schema.isGreaterThanOrEqualTo(min), Schema.isLessThanOrEqualTo(max));
export const num = (min: number, max?: number) =>
  max === undefined
    ? Schema.Finite.check(Schema.isGreaterThanOrEqualTo(min))
    : Schema.Finite.check(Schema.isGreaterThanOrEqualTo(min), Schema.isLessThanOrEqualTo(max));
export const posInt = Schema.Int.check(Schema.isGreaterThan(0));
export const posNum = Schema.Finite.check(Schema.isGreaterThan(0));
export const unit = num(0, 1);
