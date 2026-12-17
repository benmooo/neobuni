import type { MessagingPlatform } from "@neobuni/contracts";
import { Button } from "@neobuni/ui/components/button";
import { Card, CardContent } from "@neobuni/ui/components/card";
import { Input } from "@neobuni/ui/components/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@neobuni/ui/components/select";
import { Switch } from "@neobuni/ui/components/switch";

import { FormFieldBlock, FormToggleField } from "@/components/form/FormFieldBlock";

import { getMessagingTargetEmptyState, getMessagingTargetUsageHint, messagingSettingsCopy } from "./messaging-settings-copy";
import { removeItemAtIndex, updateItemAtIndex } from "./messaging-settings-model";
import { FieldHint } from "./shared";

interface TargetBase {
  alias: string;
  clientId: string;
  enabled: boolean;
  label: string;
}

type StringKeys<T> = Extract<{ [K in keyof T]-?: T[K] extends string ? K : never }[keyof T], string>;

interface SelectOption {
  hint?: string;
  label: string;
  value: string;
}

interface TargetSelect<T extends TargetBase> {
  key: StringKeys<T>;
  label: string;
  options: readonly SelectOption[];
}

interface TargetInput<T extends TargetBase> {
  hint?: string;
  key: StringKeys<T>;
  label: string;
  placeholder: string;
}

interface TargetsFieldProps<T extends TargetBase> {
  aliasHint?: string;
  aliasPlaceholder: string;
  createTarget: () => T;
  emptyFollowUp: string;
  error: string | null;
  inputs: readonly TargetInput<T>[];
  labelPlaceholder: string;
  onChange: (values: T[]) => void;
  platform: MessagingPlatform;
  select: TargetSelect<T>;
  values: readonly T[];
}

const getStringField = <T extends TargetBase, K extends StringKeys<T>>(target: T, key: K): string => {
  const value = target[key];
  return typeof value === "string" ? value : "";
};

function TargetsField<T extends TargetBase>({
  values,
  onChange,
  createTarget,
  platform,
  emptyFollowUp,
  aliasPlaceholder,
  aliasHint,
  labelPlaceholder,
  select,
  inputs,
  error,
}: TargetsFieldProps<T>) {
  const updateStringField = (index: number, key: string, value: string) => onChange(updateItemAtIndex(values, index, (item) => ({ ...item, [key]: value })));
  const updateEnabled = (index: number, enabled: boolean) => onChange(updateItemAtIndex(values, index, (item) => ({ ...item, enabled })));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div>
          <div className="font-medium text-foreground text-sm">{messagingSettingsCopy.targetsSectionTitle}</div>
          <div className="mt-1 text-muted-foreground text-xs">{getMessagingTargetUsageHint(platform)}</div>
        </div>
        <Button onClick={() => onChange([...values, createTarget()])} type="button" variant="outline">
          {messagingSettingsCopy.addTargetLabel}
        </Button>
      </div>

      {values.length === 0 ? (
        <Card size="sm">
          <CardContent className="text-muted-foreground text-xs">{getMessagingTargetEmptyState(emptyFollowUp)}</CardContent>
        </Card>
      ) : null}

      {values.map((target, index) => {
        const selected = getStringField(target, select.key);

        return (
          <Card key={target.clientId} size="sm">
            <CardContent className="space-y-3">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <FormFieldBlock hint={aliasHint} label={messagingSettingsCopy.targetAliasLabel}>
                  <Input onChange={(event) => updateStringField(index, "alias", event.target.value)} placeholder={aliasPlaceholder} value={target.alias} />
                </FormFieldBlock>

                <FormFieldBlock label="Label">
                  <Input onChange={(event) => updateStringField(index, "label", event.target.value)} placeholder={labelPlaceholder} value={target.label} />
                </FormFieldBlock>

                <FormFieldBlock hint={select.options.find((option) => option.value === selected)?.hint} label={select.label}>
                  <Select
                    onValueChange={(value) => {
                      if (value) {
                        updateStringField(index, select.key, value);
                      }
                    }}
                    value={selected}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {select.options.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormFieldBlock>

                {inputs.map((input) => (
                  <FormFieldBlock hint={input.hint} key={input.key} label={input.label}>
                    <Input
                      onChange={(event) => updateStringField(index, input.key, event.target.value)}
                      placeholder={input.placeholder}
                      value={getStringField(target, input.key)}
                    />
                  </FormFieldBlock>
                ))}
              </div>

              <div className="flex items-center justify-between">
                <FormToggleField label="启用此 Target">
                  <Switch checked={target.enabled} onCheckedChange={(checked) => updateEnabled(index, checked)} />
                </FormToggleField>

                <Button onClick={() => onChange(removeItemAtIndex(values, index))} type="button" variant="outline">
                  删除
                </Button>
              </div>
            </CardContent>
          </Card>
        );
      })}

      {error ? <FieldHint tone="destructive">{error}</FieldHint> : null}
    </div>
  );
}

export { TargetsField };
