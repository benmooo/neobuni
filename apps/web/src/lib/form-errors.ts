import type { AnyFormApi, ValidationError, ValidationLogicFn, ValidationLogicValidatorsFn } from "@tanstack/react-form";
import type { Schema } from "effect";

import { issueMessage, toFormSchema } from "./schema";

const validateCompositeForm = (schema: Schema.ConstraintDecoder<unknown>, value: unknown): string | undefined => issueMessage(schema, value);

const readValidationMessage = (errors: ValidationError[] | undefined): string | null => {
  for (const error of errors ?? []) {
    if (typeof error === "string" && error.length > 0) {
      return error;
    }

    if (error && typeof error === "object") {
      if ("message" in error && typeof error.message === "string") {
        return error.message;
      }

      if ("form" in error && Array.isArray(error.form)) {
        const nested = readValidationMessage(error.form as ValidationError[]);
        if (nested) {
          return nested;
        }
      }

      if ("fields" in error && error.fields && typeof error.fields === "object") {
        const nested = readValidationMessage(Object.values(error.fields).flat() as ValidationError[]);
        if (nested) {
          return nested;
        }
      }

      const issues = Object.values(error).filter(Array.isArray).flat();
      const message = readValidationMessage(issues as ValidationError[]);
      if (message) {
        return message;
      }
    }
  }

  return null;
};

const hasLeftAField = (form: AnyFormApi): boolean =>
  form.state.submissionAttempts > 0 || Object.values(form.state.fieldMeta).some((meta) => meta?.isBlurred === true);

const validationLogic: ValidationLogicFn = (props) => {
  const { event, form, validators } = props;

  if (event.type === "mount" || event.type === "server") {
    return props.runValidation({ form, validators: [] });
  }

  const shouldValidate = event.type === "blur" || event.type === "submit" || hasLeftAField(form);

  const dynamicValidator: ValidationLogicValidatorsFn | undefined = shouldValidate
    ? {
        cause: "dynamic",
        fn: event.async ? validators?.onDynamicAsync : validators?.onDynamic,
      }
    : undefined;

  return props.runValidation({ form, validators: [dynamicValidator] });
};

const blurThenChangeValidation = <TValidator>(validator: TValidator) => ({
  validators: { onDynamic: validator },
  validationLogic,
});

const schemaValidation = <S extends Schema.Top>(schema: S) => blurThenChangeValidation(toFormSchema(schema));

export { blurThenChangeValidation, readValidationMessage, schemaValidation, validateCompositeForm };
