import { type QqConfigSource, type QqTargetType, qqConfigInputSchema, qqConfigSchema } from "@neobuni/contracts";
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

const qqTargetFormSchema = Schema.Struct({
  alias: targetAliasSchema,
  label: targetLabelSchema,
  targetType: Schema.Literals(["group_openid", "user_openid"]),
  targetId: targetIdSchema,
  enabled: Schema.Boolean,
});

type QqTargetFormValue = typeof qqTargetFormSchema.Type;
type QqTargetDraft = QqTargetFormValue & {
  clientId: string;
};

interface QqTargetTypeOption {
  hint: string;
  label: string;
  value: QqTargetType;
}

const QQ_BASE_URL_PLACEHOLDER = "https://api.sgroup.qq.com";

const QQ_TARGET_TYPE_OPTIONS: QqTargetTypeOption[] = [
  {
    value: "group_openid",
    label: "Group OpenID",
    hint: "QQ群目标。只有拿到 group_openid 后才能发送。",
  },
  {
    value: "user_openid",
    label: "User OpenID",
    hint: "QQ 单聊目标。只有拿到用户 openid 后才能发送。",
  },
];
const QQ_SECTION_DESCRIPTION = getMessagingPlatformDescription("qq");

const qqTargetDraftSchema = Schema.Struct({
  ...qqTargetFormSchema.fields,
  clientId: clientIdSchema,
});

const qqFormSchema = Schema.Struct({
  enabled: Schema.Boolean,
  appId: Schema.Trim.check(Schema.isMaxLength(200)),
  appSecret: Schema.Trim.check(Schema.isMaxLength(400)),
  baseUrl: Schema.Trim.check(Schema.isMaxLength(500)),
  targets: Schema.mutable(Schema.Array(qqTargetDraftSchema)).check(Schema.isMaxLength(100)),
}).check(
  Schema.makeFilter((value) =>
    validateInput(qqConfigInputSchema, {
      ...value,
      targets: value.targets.map(stripClientId),
    })
  )
);

type QqFormValue = typeof qqFormSchema.Type;

const createDraftTarget = (input?: Partial<QqTargetFormValue>): QqTargetDraft => ({
  clientId: crypto.randomUUID(),
  alias: input?.alias ?? "",
  label: input?.label ?? "",
  targetType: input?.targetType ?? "group_openid",
  targetId: input?.targetId ?? "",
  enabled: input?.enabled ?? true,
});

const toDraftTargets = (targets: readonly QqTargetFormValue[]) => targets.map((target) => createDraftTarget(target));

const fetchQqConfig = async () => Schema.decodeUnknownSync(qqConfigSchema)(await api.config.messaging.qq.get());

function QqSection() {
  const queryClient = useQueryClient();
  const { data: config, isLoading } = useQuery({
    queryKey: ["config", "qq"],
    queryFn: fetchQqConfig,
  });

  if (isLoading || !config) {
    return (
      <Section description={QQ_SECTION_DESCRIPTION} title="QQ 集成">
        <Card size="sm">
          <CardContent className="text-muted-foreground text-sm">加载中…</CardContent>
        </Card>
      </Section>
    );
  }

  return (
    <QqConfigForm
      initialValue={{
        enabled: config.enabled,
        appId: config.appId,
        appSecret: config.appSecret,
        baseUrl: config.baseUrl,
        targets: toDraftTargets(config.targets),
      }}
      key={config.id}
      onSaved={() => {
        queryClient.invalidateQueries({ queryKey: ["config", "qq"] });
      }}
      source={config.source}
    />
  );
}

function QqConfigForm({ source, initialValue, onSaved }: { source: QqConfigSource; initialValue: QqFormValue; onSaved: () => void }) {
  const { onSubmit, submitError } = useFormMutation({
    mutationFn: async (value: QqFormValue) => {
      await api.config.messaging.qq.put({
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
    ...schemaValidation(qqFormSchema),
    onSubmit,
  });

  return (
    <Section description={QQ_SECTION_DESCRIPTION} title="QQ 集成">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <SummaryChip label="来源" value={getMessagingConfigSourceLabel(source)} />
        <SummaryChip label="发送状态" value={form.state.values.enabled ? "已启用" : "未启用"} />
        <SummaryChip label={messagingSettingsCopy.targetCountLabel} value={`${form.state.values.targets.length}`} />
      </div>

      {source === "env" ? <FieldHint>当前显示的是环境变量回退配置。保存后会切换为当前 Profile 的数据库配置，不再依赖全局 env。</FieldHint> : null}

      <FieldHint>
        当前阶段只接入发送 API，不包含 webhook 入站。QQ 官方文档当前写明主动推送能力已下线，所以没有 `event_id` / `msg_id`
        的情况下，主动推送请求即使发起成功，也大概率只会拿到官方错误；真正稳定可用的回复链路仍然依赖后续 webhook 接入。
      </FieldHint>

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
              <Input
                onBlur={field.handleBlur}
                onChange={(event) => field.handleChange(event.target.value)}
                placeholder="填写 QQ 机器人 App ID"
                value={field.state.value}
              />
            </FormFieldBlock>
          )}
        </form.Field>

        <form.Field name="appSecret">
          {(field) => (
            <FormFieldBlock error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null} label="App Secret">
              <Input
                onBlur={field.handleBlur}
                onChange={(event) => field.handleChange(event.target.value)}
                placeholder="填写 QQ 机器人 App Secret"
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
                placeholder={QQ_BASE_URL_PLACEHOLDER}
                value={field.state.value}
              />
            </FormFieldBlock>
          )}
        </form.Field>

        <form.Field name="enabled">
          {(field) => (
            <FormToggleField label="启用 QQ 发送">
              <Switch checked={field.state.value} onCheckedChange={field.handleChange} />
            </FormToggleField>
          )}
        </form.Field>

        <form.Field name="targets">
          {(field) => (
            <TargetsField
              aliasPlaceholder="daily_sync"
              createTarget={createDraftTarget}
              emptyFollowUp="目标别名"
              error={field.state.meta.isTouched ? fieldError(field.state.meta.errors) : null}
              inputs={[
                {
                  key: "targetId",
                  label: messagingSettingsCopy.targetIdLabel,
                  placeholder: "group_openid_xxx / user_openid_xxx",
                },
              ]}
              labelPlaceholder="家庭群"
              onChange={field.handleChange}
              platform="qq"
              select={{
                key: "targetType",
                label: messagingSettingsCopy.targetTypeLabel,
                options: QQ_TARGET_TYPE_OPTIONS,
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

export { QqSection };
