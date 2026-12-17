import { describe, expect, test } from "@effect/vitest";
import { FieldApi, FormApi } from "@tanstack/react-form";
import { Schema } from "effect";

import { emailSchema, fieldError, schemaValidation, validateInput } from "./form";

describe("schemaValidation", () => {
  test("stays quiet until blur and then validates on change", () => {
    const schema = Schema.Struct({
      email: emailSchema("请输入有效的邮箱地址。"),
    });
    const form = new FormApi({
      defaultValues: { email: "" },
      ...schemaValidation(schema),
      onSubmit: () => undefined,
    });
    const unmountForm = form.mount();
    const emailField = new FieldApi({ form, name: "email" });
    const unmountField = emailField.mount();

    try {
      emailField.handleChange("not-an-email");
      expect(fieldError(emailField.state.meta.errors)).toBeNull();
      expect(form.state.canSubmit).toBe(true);

      emailField.handleBlur();
      expect(fieldError(emailField.state.meta.errors)).toBe("请输入有效的邮箱地址。");

      emailField.handleChange("buni@example.com");
      expect(fieldError(emailField.state.meta.errors)).toBeNull();

      emailField.handleChange("still-not-an-email");
      expect(fieldError(emailField.state.meta.errors)).toBe("请输入有效的邮箱地址。");
    } finally {
      unmountField();
      unmountForm();
    }
  });

  test("blocks submission until schema issues are fixed", async () => {
    const schema = Schema.Struct({
      email: emailSchema("请输入有效的邮箱地址。"),
    });
    let submissions = 0;
    const form = new FormApi({
      defaultValues: { email: "" },
      ...schemaValidation(schema),
      onSubmit: () => {
        submissions += 1;
      },
    });
    const unmount = form.mount();

    try {
      await form.handleSubmit();
      expect(submissions).toBe(0);
      expect(fieldError(form.state.errors)).toBe("请输入有效的邮箱地址。");

      form.setFieldValue("email", "buni@example.com");
      await form.handleSubmit();
      expect(submissions).toBe(1);
    } finally {
      unmount();
    }
  });

  test("routes nested contract issues to fields and form errors", async () => {
    const contract = Schema.Struct({
      targets: Schema.Array(
        Schema.Struct({
          alias: Schema.String.check(Schema.isPattern(/^[a-z]+$/, { message: "Alias must be lowercase." })),
        })
      ),
    });
    const formSchema = Schema.Struct({
      targets: Schema.mutable(Schema.Array(Schema.Struct({ alias: Schema.String }))),
    }).check(Schema.makeFilter((value) => validateInput(contract, value)));

    const form = new FormApi({
      defaultValues: { targets: [{ alias: "Bad Alias" }] },
      ...schemaValidation(formSchema),
      onSubmit: () => undefined,
    });
    const unmountForm = form.mount();
    const aliasField = new FieldApi({ form, name: "targets[0].alias" });
    const unmountField = aliasField.mount();

    try {
      await form.handleSubmit();
      expect(form.state.canSubmit).toBe(false);
      expect(fieldError(form.state.errors)).toBe("Alias must be lowercase.");
      expect(fieldError(aliasField.state.meta.errors)).toBe("Alias must be lowercase.");

      aliasField.handleChange("validalias");
      await aliasField.validate("change");
      expect(fieldError(aliasField.state.meta.errors)).toBeNull();
      expect(form.state.canSubmit).toBe(true);
    } finally {
      unmountField();
      unmountForm();
    }
  });
});
