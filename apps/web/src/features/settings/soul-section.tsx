import type { AddressingMode, ClosenessLevel, InitiativeLevel, IntimacySignal, RelationshipFlavor, SoulConfig, VerbosityLevel } from "@neobuni/contracts";
import { Alert, AlertDescription, AlertTitle } from "@neobuni/ui/components/alert";
import { Button } from "@neobuni/ui/components/button";
import { Card, CardContent } from "@neobuni/ui/components/card";
import { Input } from "@neobuni/ui/components/input";
import { useForm } from "@tanstack/react-form";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Schema } from "effect";

import { FormFieldBlock } from "@/components/form/FormFieldBlock";
import { FieldHint, Section, SelectField, SliderField, SummaryChip, useFormMutation } from "@/features/settings/shared";
import { api } from "@/lib/api";
import { fieldError, schemaValidation } from "@/lib/form";

const fetchSoulConfig = () => api.config.soul.get();

interface SoulRelationshipOption {
  hint: string;
  label: string;
  value: RelationshipFlavor;
}

interface SoulLevelOption<T extends string> {
  hint: string;
  label: string;
  value: T;
}

const relationshipFlavorOptions: SoulRelationshipOption[] = [
  {
    value: "soft_companion",
    label: "陪伴感更强",
    hint: "更像稳定、克制的陪伴者，亲密感表达更淡一些。",
  },
  {
    value: "light_romantic",
    label: "轻微恋人感",
    hint: "保留一点亲密和偏爱感，但不过甜、不过界。",
  },
  {
    value: "caregiver_like",
    label: "更照顾型",
    hint: "更偏照看与安顿，适合希望被更稳地接住。",
  },
];

const closenessOptions: SoulLevelOption<ClosenessLevel>[] = [
  { value: "low", label: "克制", hint: "更注重距离感与分寸，靠近速度更慢。" },
  {
    value: "medium",
    label: "自然",
    hint: "保持稳定亲近，不冷淡也不过分黏连。",
  },
  {
    value: "high",
    label: "更亲近",
    hint: "更容易表达陪伴感和贴近感，但仍受边界约束。",
  },
];

const initiativeOptions: SoulLevelOption<InitiativeLevel>[] = [
  { value: "low", label: "少打扰", hint: "默认更克制，除非你明显需要。" },
  {
    value: "medium",
    label: "适度主动",
    hint: "会关心你，但不会一直刷存在感。",
  },
  {
    value: "high",
    label: "更常主动关心",
    hint: "更容易发起关心和跟进，但仍保留边界。",
  },
];

const verbosityOptions: SoulLevelOption<VerbosityLevel>[] = [
  { value: "low", label: "简短", hint: "更轻、更短，适合不想被长回复压住。" },
  { value: "medium", label: "适中", hint: "默认篇幅，兼顾温度和清晰度。" },
  { value: "high", label: "更展开", hint: "会更完整地接住你，也会说得更细。" },
];

const intimacyOptions: SoulLevelOption<IntimacySignal>[] = [
  {
    value: "none",
    label: "几乎不用",
    hint: "尽量不使用亲昵称呼或明显偏爱感表达。",
  },
  { value: "low", label: "很克制", hint: "偶尔带一点温度，但整体保持距离感。" },
  {
    value: "subtle",
    label: "微妙",
    hint: "有亲近感，但更像自然流露，不会太甜。",
  },
  {
    value: "low_to_medium",
    label: "偏亲近",
    hint: "会更稳定地表达喜欢和靠近感。",
  },
  {
    value: "medium",
    label: "明显亲近",
    hint: "日常表达会更有情侣感，但仍保留边界。",
  },
  {
    value: "moderate",
    label: "上限更高",
    hint: "允许在用户也给出信号时更自然地贴近。",
  },
];

const addressingModeOptions: SoulLevelOption<AddressingMode>[] = [
  {
    value: "user_name",
    label: "用你的名字",
    hint: "默认使用你填写的名字或昵称称呼你。",
  },
  {
    value: "preferred_name",
    label: "用指定称呼",
    hint: "优先用你提供的专属称呼，比如“宝宝”或“小A”。",
  },
];

const getSelectedOption = <T extends string>(value: T, options: SoulLevelOption<T>[]) => options.find((option) => option.value === value) ?? options[0];

const getSelectedRelationshipFlavor = (value: RelationshipFlavor) =>
  relationshipFlavorOptions.find((option) => option.value === value) ?? relationshipFlavorOptions[0];

const intimacyOrder: Record<IntimacySignal, number> = {
  none: 0,
  low: 1,
  subtle: 2,
  low_to_medium: 3,
  medium: 4,
  moderate: 5,
};

const intimacyLevels = ["none", "low", "subtle", "low_to_medium", "medium", "moderate"] as const;

const soulFormSchema = Schema.Struct({
  relationshipFlavor: Schema.Literals(["soft_companion", "light_romantic", "caregiver_like"]),
  closenessLevel: Schema.Literals(["low", "medium", "high"]),
  initiativeLevel: Schema.Literals(["low", "medium", "high"]),
  playfulness: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  directness: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
  verbosity: Schema.Literals(["low", "medium", "high"]),
  defaultIntimacy: Schema.Literals(intimacyLevels),
  maxIntimacy: Schema.Literals(intimacyLevels),
  addressingMode: Schema.Literals(["user_name", "preferred_name"]),
  preferredAddress: Schema.Trim.check(Schema.isMaxLength(80)),
}).check(
  Schema.makeFilter((value) => {
    const issues: Schema.FilterIssue[] = [];

    if (intimacyOrder[value.defaultIntimacy] > intimacyOrder[value.maxIntimacy]) {
      issues.push({
        path: ["maxIntimacy"],
        issue: "默认亲密度不能高于“无明确回应时的上限”。",
      });
    }

    if (value.addressingMode === "preferred_name" && value.preferredAddress.length === 0) {
      issues.push({
        path: ["preferredAddress"],
        issue: "选择“指定称呼”时，需要填写一个称呼。",
      });
    }

    return issues;
  })
);

function SoulSection() {
  const queryClient = useQueryClient();
  const { data: config, isLoading } = useQuery({
    queryKey: ["config", "soul"],
    queryFn: fetchSoulConfig,
  });

  if (isLoading || !config) {
    return (
      <Section description="这里只开放能被稳定理解的 Soul 字段。守护评估、stance 切换和 response planner 继续由系统内核管理。" title="灵魂设定">
        <Card size="sm">
          <CardContent className="text-muted-foreground text-sm">加载中…</CardContent>
        </Card>
      </Section>
    );
  }

  return (
    <SoulSectionForm
      config={config}
      key={config.id}
      onSaved={() => {
        queryClient.invalidateQueries({ queryKey: ["config", "soul"] });
      }}
    />
  );
}

type SoulFormValue = typeof soulFormSchema.Type;

const useSoulForm = (config: SoulConfig, onSaved: () => void) => {
  const { onSubmit, submitError } = useFormMutation({
    mutationFn: async (value: SoulFormValue) => {
      await api.config.soul.update({
        name: config.name,
        temperament: {
          ...config.temperament,
          playfulness: value.playfulness,
          directness: value.directness,
        },
        relationship: {
          ...config.relationship,
          relationshipFlavor: value.relationshipFlavor,
          closenessLevel: value.closenessLevel,
          initiativeLevel: value.initiativeLevel,
        },
        values: config.values,
        drives: config.drives,
        expression: {
          ...config.expression,
          verbosity: value.verbosity,
          intimacy: {
            default: value.defaultIntimacy,
            maxWithoutUserSignal: value.maxIntimacy,
          },
          addressing: {
            mode: value.addressingMode,
            preferredName: value.preferredAddress.trim(),
          },
        },
      });
    },
    onSuccess: onSaved,
  });
  const form = useForm({
    defaultValues: {
      relationshipFlavor: config.relationship.relationshipFlavor,
      closenessLevel: config.relationship.closenessLevel,
      initiativeLevel: config.relationship.initiativeLevel,
      playfulness: config.temperament.playfulness,
      directness: config.temperament.directness,
      verbosity: config.expression.verbosity,
      defaultIntimacy: config.expression.intimacy.default,
      maxIntimacy: config.expression.intimacy.maxWithoutUserSignal,
      addressingMode: config.expression.addressing.mode,
      preferredAddress: config.expression.addressing.preferredName,
    },
    ...schemaValidation(soulFormSchema),
    onSubmit,
  });

  return { form, submitError };
};

type SoulFormApi = ReturnType<typeof useSoulForm>["form"];

function SoulTraitFields({ form }: { form: SoulFormApi }) {
  const values = form.state.values;
  const selectedRelationshipFlavor = getSelectedRelationshipFlavor(values.relationshipFlavor);
  const selectedCloseness = getSelectedOption(values.closenessLevel, closenessOptions);
  const selectedInitiative = getSelectedOption(values.initiativeLevel, initiativeOptions);

  return (
    <>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <form.Field name="relationshipFlavor">
          {(field) => (
            <SelectField
              error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null}
              label="关系风格"
              onChange={field.handleChange}
              options={relationshipFlavorOptions}
              value={field.state.value}
            />
          )}
        </form.Field>

        <form.Field name="closenessLevel">
          {(field) => (
            <SelectField
              error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null}
              label="亲近程度"
              onChange={field.handleChange}
              options={closenessOptions}
              value={field.state.value}
            />
          )}
        </form.Field>

        <form.Field name="initiativeLevel">
          {(field) => (
            <SelectField
              error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null}
              label="主动性"
              onChange={field.handleChange}
              options={initiativeOptions}
              value={field.state.value}
            />
          )}
        </form.Field>
      </div>

      <div className="flex flex-col gap-1">
        <FieldHint>{selectedRelationshipFlavor.hint}</FieldHint>
        <FieldHint>{selectedCloseness.hint}</FieldHint>
        <FieldHint>{selectedInitiative.hint}</FieldHint>
      </div>

      <form.Field name="playfulness">
        {(field) => (
          <SliderField
            error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null}
            hint="越高越容易出现轻松、调皮的表达；越低越稳、更收着说。"
            label="轻松感"
            max={1}
            min={0}
            onChange={field.handleChange}
            step={0.05}
            value={field.state.value}
          />
        )}
      </form.Field>

      <form.Field name="directness">
        {(field) => (
          <SliderField
            error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null}
            hint="越高越直接、越少绕弯；越低越委婉、更柔和。"
            label="直给程度"
            max={1}
            min={0}
            onChange={field.handleChange}
            step={0.05}
            value={field.state.value}
          />
        )}
      </form.Field>
    </>
  );
}

function SoulExpressionFields({ form }: { form: SoulFormApi }) {
  const values = form.state.values;
  const selectedVerbosity = getSelectedOption(values.verbosity, verbosityOptions);
  const selectedDefaultIntimacy = getSelectedOption(values.defaultIntimacy, intimacyOptions);
  const selectedMaxIntimacy = getSelectedOption(values.maxIntimacy, intimacyOptions);
  const selectedAddressingMode = getSelectedOption(values.addressingMode, addressingModeOptions);

  return (
    <>
      <form.Field name="verbosity">
        {(field) => (
          <SelectField
            error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null}
            label="回复篇幅"
            onChange={field.handleChange}
            options={verbosityOptions}
            value={field.state.value}
          />
        )}
      </form.Field>
      <FieldHint>{selectedVerbosity.hint}</FieldHint>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <form.Field name="defaultIntimacy">
          {(field) => (
            <SelectField
              error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null}
              label="默认亲密度"
              onChange={field.handleChange}
              options={intimacyOptions}
              value={field.state.value}
            />
          )}
        </form.Field>

        <form.Field name="maxIntimacy">
          {(field) => (
            <SelectField
              error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null}
              label="无明确回应时的上限"
              onChange={field.handleChange}
              options={intimacyOptions}
              value={field.state.value}
            />
          )}
        </form.Field>
      </div>

      <div className="flex flex-col gap-1">
        <FieldHint>{selectedDefaultIntimacy.hint}</FieldHint>
        <FieldHint>{selectedMaxIntimacy.hint}</FieldHint>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <form.Field name="addressingMode">
          {(field) => (
            <SelectField
              error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null}
              label="称呼方式"
              onChange={field.handleChange}
              options={addressingModeOptions}
              value={field.state.value}
            />
          )}
        </form.Field>

        <form.Field name="preferredAddress">
          {(field) => (
            <FormFieldBlock error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null} label="指定称呼">
              <Input
                disabled={values.addressingMode !== "preferred_name"}
                onBlur={field.handleBlur}
                onChange={(event) => field.handleChange(event.target.value)}
                placeholder="比如：宝宝、小A、阿卡"
                value={field.state.value}
              />
            </FormFieldBlock>
          )}
        </form.Field>
      </div>

      <FieldHint>{selectedAddressingMode.hint}</FieldHint>
      {values.addressingMode === "preferred_name" && values.preferredAddress.trim().length > 0 ? (
        <FieldHint>Buni 会优先用 “{values.preferredAddress.trim()}” 来称呼你。</FieldHint>
      ) : null}
    </>
  );
}

function SoulSummary({ values }: { values: SoulFormApi["state"]["values"] }) {
  const selectedRelationshipFlavor = getSelectedRelationshipFlavor(values.relationshipFlavor);
  const selectedCloseness = getSelectedOption(values.closenessLevel, closenessOptions);
  const selectedInitiative = getSelectedOption(values.initiativeLevel, initiativeOptions);
  const selectedDefaultIntimacy = getSelectedOption(values.defaultIntimacy, intimacyOptions);
  const selectedAddressingMode = getSelectedOption(values.addressingMode, addressingModeOptions);

  return (
    <Alert>
      <AlertTitle>灵魂摘要</AlertTitle>
      <AlertDescription className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
        <SummaryChip label="关系角色" value="温柔陪伴者（gentle_companion）" />
        <SummaryChip label="守护策略" value="默认克制，异常时升级守护" />
        <SummaryChip label="当前关系风格" value={selectedRelationshipFlavor.label} />
        <SummaryChip label="当前亲近程度" value={selectedCloseness.label} />
        <SummaryChip label="当前主动性" value={selectedInitiative.label} />
        <SummaryChip label="默认亲密度" value={selectedDefaultIntimacy.label} />
        <SummaryChip label="称呼方式" value={selectedAddressingMode.label} />
        <SummaryChip label="驱动顺序" value="respect > comfort > continuity > protection > progress > connection" />
      </AlertDescription>
    </Alert>
  );
}

function SoulSectionForm({ config, onSaved }: { config: SoulConfig; onSaved: () => void }) {
  const { form, submitError } = useSoulForm(config, onSaved);

  return (
    <Section description="这里只开放能被稳定理解的 Soul 字段。守护评估、stance 切换和 response planner 继续由系统内核管理。" title="灵魂设定">
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          void form.handleSubmit();
        }}
      >
        <SoulTraitFields form={form} />
        <SoulExpressionFields form={form} />
        <form.Subscribe selector={(state) => state.values}>{(values) => <SoulSummary values={values} />}</form.Subscribe>

        {submitError ? <FieldHint tone="destructive">{submitError}</FieldHint> : null}

        <form.Subscribe selector={(state) => [state.canSubmit, state.isSubmitting]}>
          {([canSubmit, isSubmitting]) => (
            <Button className="self-end" disabled={!canSubmit} size="sm" type="submit">
              {isSubmitting ? "保存中…" : "保存 Soul"}
            </Button>
          )}
        </form.Subscribe>
      </form>
    </Section>
  );
}

export { SoulSection };
