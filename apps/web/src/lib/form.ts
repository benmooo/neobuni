import type { AnyFormApi, ValidationLogicFn, ValidationLogicValidatorsFn } from "@tanstack/react-form";
import { Predicate, Result, Schema, SchemaIssue, type StandardSchema } from "effect";

type Decodable = Schema.ConstraintDecoder<unknown>;

interface FormValidationError {
  readonly fields: Record<string, string>;
  readonly form: string | undefined;
}

const issueFormatter = SchemaIssue.makeFormatterStandardSchemaV1();

const pathToFieldName = (path: StandardSchema.StandardSchemaV1.Issue["path"], value: unknown) => {
  let current = value;
  let fieldName = "";

  for (const [index, segment] of (path ?? []).entries()) {
    const key = typeof segment === "object" ? segment.key : segment;

    if (Array.isArray(current) && !Number.isNaN(Number(key))) {
      fieldName += `[${Number(key)}]`;
    } else {
      fieldName += `${index === 0 ? "" : "."}${String(key)}`;
    }

    current = Predicate.isObject(current) ? Reflect.get(current, key) : undefined;
  }

  return fieldName;
};

export const validateInput = <S extends Decodable>(schema: S, input: unknown): Schema.FilterOutput => {
  const result = Schema.decodeUnknownResult(schema)(input);
  return Result.isFailure(result) ? result.failure.issue : undefined;
};

const validateForm = <S extends Decodable>(schema: S, value: unknown): FormValidationError | undefined => {
  const result = Schema.decodeUnknownResult(schema)(value, { errors: "all" });

  if (Result.isSuccess(result)) {
    return undefined;
  }

  const issues = issueFormatter(result.failure.issue).issues;
  const fields: Record<string, string> = {};

  for (const issue of issues) {
    const fieldName = pathToFieldName(issue.path, value);

    if (fieldName.length === 0) {
      continue;
    }

    const rootField = fieldName.split(/[.[]/, 1)[0] ?? fieldName;
    fields[fieldName] ??= issue.message;
    fields[rootField] ??= issue.message;
  }

  return { fields, form: issues[0]?.message };
};

const hasLeftAField = (form: AnyFormApi): boolean =>
  form.state.submissionAttempts > 0 || Object.values(form.state.fieldMeta).some((meta) => meta?.isBlurred === true);

const validationLogic: ValidationLogicFn = ({ event, form, validators, runValidation }) => {
  if (event.type === "mount" || event.type === "server") {
    return runValidation({ form, validators: [] });
  }

  const shouldValidate = event.type === "blur" || event.type === "submit" || hasLeftAField(form);

  const dynamicValidator: ValidationLogicValidatorsFn | undefined = shouldValidate
    ? {
        cause: "dynamic",
        fn: event.async ? validators?.onDynamicAsync : validators?.onDynamic,
      }
    : undefined;

  return runValidation({ form, validators: [dynamicValidator] });
};

export const schemaValidation = <S extends Decodable>(schema: S) => ({
  validators: {
    onDynamic: ({ value }: { value: unknown }) => validateForm(schema, value),
  },
  validationLogic,
});

export const fieldError = (errors: readonly unknown[] | undefined): string | null => {
  for (const error of errors ?? []) {
    if (Predicate.isString(error) && error.length > 0) {
      return error;
    }
  }

  return null;
};

const emailPattern = /^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;

export const emailSchema = (message = "请输入有效的邮箱地址。") => Schema.String.check(Schema.isPattern(emailPattern, { message }));
