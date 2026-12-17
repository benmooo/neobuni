import { type FeishuConfigSource, type FeishuReceiveIdType, feishuConfigInputSchema, feishuConfigSchema } from "@neobuni/contracts";
import { Button } from "@neobuni/ui/components/button";
import { Card, CardContent } from "@neobuni/ui/components/card";
import { Input } from "@neobuni/ui/components/input";
import { Switch } from "@neobuni/ui/components/switch";
import { useForm } from "@tanstack/react-form";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Schema } from "effect";

import { FormFieldBlock, FormToggleField } from "@/components/form/FormFieldBlock";
import { api } from "@/lib/api";
import { fieldError, schemaValidation, validateInput } from "@/lib/form";

import { getMessagingPlatformDescription, messagingSettingsCopy } from "./messaging-settings-copy";
import { clientIdSchema, getMessagingConfigSourceLabel, stripClientId, targetAliasSchema, targetIdSchema, targetLabelSchema } from "./messaging-settings-model";
import { TargetsField } from "./messaging-targets-field";
import { FieldHint, Section, SummaryChip, useFormMutation } from "./shared";

const feishuTargetFormSchema = Schema.Struct({
  alias: targetAliasSchema,
  label: targetLabelSchema,
  receiveIdType: Schema.Literals(["chat_id", "open_id", "user_id", "union_id", "email"]),
  receiveId: targetIdSchema,
  enabled: Schema.Boolean,
});

type FeishuTargetFormValue = typeof feishuTargetFormSchema.Type;
type FeishuTargetDraft = FeishuTargetFormValue & {
  clientId: string;
};

interface FeishuReceiveIdTypeOption {
  hint: string;
  label: string;
  value: FeishuReceiveIdType;
}

const FEISHU_BASE_URL_PLACEHOLDER = "https://open.feishu.cn/open-apis";

const FEISHU_RECEIVE_ID_TYPE_OPTIONS: FeishuReceiveIdTypeOption[] = [
  { value: "chat_id", label: "Chat ID", hint: "群聊或会话发送，最常用。" },
  { value: "open_id", label: "Open ID", hint: "按用户 open_id 定向发送。" },
  { value: "user_id", label: "User ID", hint: "按用户 user_id 定向发送。" },
  { value: "union_id", label: "Union ID", hint: "按 union_id 定向发送。" },
  { value: "email", label: "Email", hint: "按邮箱地址定向发送。" },
];
const FEISHU_SECTION_DESCRIPTION = getMessagingPlatformDescription("feishu");

const feishuTargetDraftSchema = Schema.Struct({
  ...feishuTargetFormSchema.fields,
  clientId: clientIdSchema,
});

const feishuFormSchema = Schema.Struct({
  enabled: Schema.Boolean,
  appId: Schema.Trim.check(Schema.isMaxLength(200)),
  appSecret: Schema.Trim.check(Schema.isMaxLength(400)),
  baseUrl: Schema.Trim.check(Schema.isMaxLength(500)),
  targets: Schema.mutable(Schema.Array(feishuTargetDraftSchema)).check(Schema.isMaxLength(100)),
}).check(
  Schema.makeFilter((value) =>
    validateInput(feishuConfigInputSchema, {
      ...value,
      targets: value.targets.map(stripClientId),
    })
  )
);

type FeishuFormValue = typeof feishuFormSchema.Type;

const createDraftTarget = (input?: Partial<FeishuTargetFormValue>): FeishuTargetDraft => ({
  clientId: crypto.randomUUID(),
  alias: input?.alias ?? "",
  label: input?.label ?? "",
  receiveIdType: input?.receiveIdType ?? "chat_id",
  receiveId: input?.receiveId ?? "",
  enabled: input?.enabled ?? true,
});

const toDraftTargets = (targets: readonly FeishuTargetFormValue[]) => targets.map((target) => createDraftTarget(target));

const fetchFeishuConfig = async () => Schema.decodeUnknownSync(feishuConfigSchema)(await api.config.messaging.feishu.get());

function FeishuSection() {
  const queryClient = useQueryClient();
  const { data: config, isLoading } = useQuery({
    queryKey: ["config", "feishu"],
    queryFn: fetchFeishuConfig,
  });

  if (isLoading || !config) {
    return (
      <Section description={FEISHU_SECTION_DESCRIPTION} title="Feishu 集成">
        <Card size="sm">
          <CardContent className="text-muted-foreground text-sm">加载中…</CardContent>
        </Card>
      </Section>
    );
  }

  return (
    <FeishuConfigForm
      initialValue={{
        enabled: config.enabled,
        appId: config.appId,
        appSecret: config.appSecret,
        baseUrl: config.baseUrl,
        targets: toDraftTargets(config.targets),
      }}
      key={config.id}
      onSaved={() => {
        queryClient.invalidateQueries({ queryKey: ["config", "feishu"] });
      }}
      source={config.source}
    />
  );
}

function FeishuConfigForm({ source, initialValue, onSaved }: { source: FeishuConfigSource; initialValue: FeishuFormValue; onSaved: () => void }) {
  const { onSubmit, submitError } = useFormMutation({
    mutationFn: async (value: FeishuFormValue) => {
      await api.config.messaging.feishu.put({
        enabled: value.enabled,
        appId: value.appId,
        appSecret: value.appSecret,
        baseUrl: value.baseUrl,
        targets: value.targets.map(stripClientId),
      });
    },
    onSuccess: onSaved,
  });

  const form = useForm({
    defaultValues: initialValue,
    ...schemaValidation(feishuFormSchema),
    onSubmit,
  });

  return (
    <Section description={FEISHU_SECTION_DESCRIPTION} title="Feishu 集成">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <SummaryChip label="来源" value={getMessagingConfigSourceLabel(source)} />
        <SummaryChip label="发送状态" value={form.state.values.enabled ? "已启用" : "未启用"} />
        <SummaryChip label={messagingSettingsCopy.targetCountLabel} value={`${form.state.values.targets.length}`} />
      </div>

      {source === "env" ? <FieldHint>当前显示的是环境变量回退配置。保存后会切换为当前 Profile 的数据库配置，不再依赖全局 env。</FieldHint> : null}

      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          void form.handleSubmit();
        }}
      >
        <form.Field name="appId">
          {(field) => (
            <FormFieldBlock error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null} label="App ID">
              <Input onBlur={field.handleBlur} onChange={(event) => field.handleChange(event.target.value)} placeholder="cli_xxx" value={field.state.value} />
            </FormFieldBlock>
          )}
        </form.Field>

        <form.Field name="appSecret">
          {(field) => (
            <FormFieldBlock error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null} label="App Secret">
              <Input
                onBlur={field.handleBlur}
                onChange={(event) => field.handleChange(event.target.value)}
                placeholder="填写飞书应用密钥"
                type="password"
                value={field.state.value}
              />
            </FormFieldBlock>
          )}
        </form.Field>

        <form.Field name="baseUrl">
          {(field) => (
            <FormFieldBlock error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null} label="Base URL（可选）">
              <Input
                onBlur={field.handleBlur}
                onChange={(event) => field.handleChange(event.target.value)}
                placeholder={FEISHU_BASE_URL_PLACEHOLDER}
                value={field.state.value}
              />
            </FormFieldBlock>
          )}
        </form.Field>

        <form.Field name="enabled">
          {(field) => (
            <FormToggleField label="启用 Feishu 发送">
              <Switch checked={field.state.value} onCheckedChange={field.handleChange} />
            </FormToggleField>
          )}
        </form.Field>

        <form.Field name="targets">
          {(field) => (
            <TargetsField
              aliasPlaceholder="daily_sync"
              createTarget={createDraftTarget}
              emptyFollowUp="群聊或会话别名"
              error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null}
              inputs={[
                {
                  key: "receiveId",
                  label: messagingSettingsCopy.targetIdLabel,
                  placeholder: "oc_xxx / ou_xxx / 邮箱",
                },
              ]}
              labelPlaceholder="Daily Sync Group"
              onChange={field.handleChange}
              platform="feishu"
              select={{
                key: "receiveIdType",
                label: messagingSettingsCopy.targetTypeLabel,
                options: FEISHU_RECEIVE_ID_TYPE_OPTIONS,
              }}
              values={field.state.value}
            />
          )}
        </form.Field>

        {submitError ? <FieldHint tone="destructive">{submitError}</FieldHint> : null}

        <form.Subscribe selector={(state) => [state.canSubmit, state.isSubmitting]}>
          {([canSubmit, isSubmitting]) => (
            <Button className="self-end" disabled={!canSubmit} size="sm" type="submit">
              {isSubmitting ? "保存中…" : "保存"}
            </Button>
          )}
        </form.Subscribe>
      </form>
    </Section>
  );
}

export { FeishuSection };
