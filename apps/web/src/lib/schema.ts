import type { Infer } from "@neobuni/contracts";
import { Result, Schema, type SchemaAST, SchemaIssue, type StandardSchema } from "effect";

export { Schema };

type Decoder = Schema.ConstraintDecoder<unknown>;

interface FormIssue {
  readonly issue: string;
  readonly path: PropertyKey[];
}

interface StringOptions {
  readonly max?: number;
  readonly message?: string;
  readonly min?: number;
}

const stringChecks = (options: StringOptions) => {
  const checks: SchemaAST.Check<string>[] = [];

  if (options.min !== undefined) {
    checks.push(Schema.isMinLength(options.min, options.message ? { message: options.message } : undefined));
  }
  if (options.max !== undefined) {
    checks.push(Schema.isMaxLength(options.max, options.message ? { message: options.message } : undefined));
  }

  return checks;
};

export const trimmedString = (options: StringOptions = {}) => {
  const [first, ...rest] = stringChecks(options);
  return first === undefined ? Schema.Trim : Schema.Trim.check(first, ...rest);
};

export const boundedString = (options: StringOptions = {}) => {
  const [first, ...rest] = stringChecks(options);
  return first === undefined ? Schema.String : Schema.String.check(first, ...rest);
};

export const literals = <const L extends readonly SchemaAST.LiteralValue[]>(values: L) => Schema.Literals(values);

export const optional = <S extends Schema.Top>(schema: S) => Schema.optional(schema);

export const refine = <S extends Schema.Top>(schema: S, predicate: (value: S["Type"]) => boolean, message = "Invalid value") =>
  schema.check(Schema.makeFilter((value: S["Type"]) => (predicate(value) ? undefined : message)));

export const mutableArray = <S extends Schema.Top>(schema: S) => Schema.mutable(Schema.Array(schema));

const decoder = (schema: Schema.Top) => schema as unknown as Decoder;

export const parse = <S extends Schema.Top>(schema: S, value: unknown): Infer<S> => Schema.decodeUnknownSync(decoder(schema))(value) as Infer<S>;

export const parseArray = <S extends Schema.Top>(schema: S, value: unknown): Infer<S>[] =>
  [...Schema.decodeUnknownSync(Schema.Array(decoder(schema)))(value)] as Infer<S>[];

export const toFormSchema = <S extends Schema.Top>(schema: S): S & StandardSchema.StandardSchemaV1<S["Encoded"], S["Type"]> =>
  Schema.toStandardSchemaV1(decoder(schema)) as unknown as S & StandardSchema.StandardSchemaV1<S["Encoded"], S["Type"]>;

const standardIssueFormatter = SchemaIssue.makeFormatterStandardSchemaV1();

const toFilterIssues = (issue: SchemaIssue.Issue): FormIssue[] =>
  standardIssueFormatter(issue).issues.map((item) => ({
    path: [...(item.path ?? [])].map((segment) => (typeof segment === "object" ? segment.key : segment)),
    issue: item.message,
  }));

export const issueMessage = (schema: Decoder, value: unknown) => {
  const result = Schema.decodeUnknownResult(schema)(value);
  return Result.isFailure(result) ? toFilterIssues(result.failure.issue)[0]?.issue : undefined;
};

export const checkAgainst = <Form extends Schema.Top>(formSchema: Form, contractSchema: Decoder, toInput: (value: Form["Type"]) => unknown): Form =>
  formSchema.check(
    Schema.makeFilter((value: Form["Type"]): Schema.FilterOutput => {
      const result = Schema.decodeUnknownResult(contractSchema)(toInput(value));
      return Result.isFailure(result) ? toFilterIssues(result.failure.issue) : undefined;
    })
  ) as unknown as Form;

export const checkIssues = <Form extends Schema.Top>(formSchema: Form, toIssues: (value: Form["Type"]) => Schema.FilterIssue[]): Form =>
  formSchema.check(
    Schema.makeFilter((value: Form["Type"]): Schema.FilterOutput => {
      const issues = toIssues(value);
      return issues.length > 0 ? issues : undefined;
    })
  ) as unknown as Form;

const emailPattern = /^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;

export const emailSchema = (message = "请输入有效的邮箱地址。") => Schema.String.check(Schema.isPattern(emailPattern, { message }));
