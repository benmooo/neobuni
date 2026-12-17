import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@neobuni/ui/components/card";
import { FieldDescription, FieldError } from "@neobuni/ui/components/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@neobuni/ui/components/select";
import { Slider } from "@neobuni/ui/components/slider";
import { cn } from "@neobuni/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";

import { FormFieldBlock } from "@/components/form/FormFieldBlock";

function Section({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader className="gap-1">
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">{children}</CardContent>
    </Card>
  );
}

function SectionGroup({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="px-1">
        <h2 className="font-semibold text-base tracking-tight">{title}</h2>
        <p className="mt-1 text-muted-foreground text-xs">{description}</p>
      </div>
      <div className="flex flex-col gap-3">{children}</div>
    </div>
  );
}

function FieldHint({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "destructive" }) {
  return tone === "destructive" ? <FieldError>{children}</FieldError> : <FieldDescription className={cn("text-xs")}>{children}</FieldDescription>;
}

function SummaryChip({ label, value }: { label: string; value: string }) {
  return (
    <Card size="sm">
      <CardContent className="space-y-1">
        <div className="text-[11px] text-muted-foreground">{label}</div>
        <div className="font-medium text-sm">{value}</div>
      </CardContent>
    </Card>
  );
}

interface SelectOption<T extends string> {
  readonly label: string;
  readonly value: T;
}

function SelectField<T extends string>({
  disabled,
  error,
  hint,
  label,
  onChange,
  options,
  value,
}: {
  disabled?: boolean;
  error?: string | null;
  hint?: string;
  label: string;
  onChange: (value: T) => void;
  options: readonly SelectOption<T>[];
  value: T;
}) {
  return (
    <FormFieldBlock error={error} hint={hint} label={label}>
      <Select
        disabled={disabled}
        onValueChange={(next) => {
          const option = options.find((item) => item.value === next);

          if (option) {
            onChange(option.value);
          }
        }}
        value={value}
      >
        <SelectTrigger className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormFieldBlock>
  );
}

function SliderField({
  error,
  hint,
  label,
  max,
  min,
  onChange,
  step,
  value,
}: {
  error?: string | null;
  hint?: string;
  label: string;
  max: number;
  min: number;
  onChange: (value: number) => void;
  step: number;
  value: number;
}) {
  return (
    <FormFieldBlock error={error} hint={hint} label={label}>
      <Slider
        max={max}
        min={min}
        onValueChange={(values) => {
          const next = Array.isArray(values) ? values[0] : values;

          if (typeof next === "number") {
            onChange(next);
          }
        }}
        step={step}
        value={[value]}
      />
    </FormFieldBlock>
  );
}

const getMutationErrorMessage = (error: unknown) => (error instanceof Error ? error.message : "保存失败，请检查配置后重试。");

const useFormMutation = <TValue, TResult>({ mutationFn, onSuccess }: { mutationFn: (value: TValue) => Promise<TResult>; onSuccess?: () => void }) => {
  const [submitError, setSubmitError] = useState<string | null>(null);
  const mutation = useMutation({ mutationFn, onSuccess });
  const onSubmit = async ({ value }: { value: TValue }) => {
    setSubmitError(null);

    try {
      await mutation.mutateAsync(value);
    } catch (error) {
      setSubmitError(getMutationErrorMessage(error));
    }
  };

  return { mutation, onSubmit, submitError };
};

export { FieldHint, getMutationErrorMessage, Section, SectionGroup, SelectField, SliderField, SummaryChip, useFormMutation };
