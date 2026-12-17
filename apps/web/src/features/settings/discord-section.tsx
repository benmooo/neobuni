import {
  type DiscordMessagingConfig,
  discordMessagingConfigInputSchema,
  discordMessagingConfigSchema,
  type MessagingConfigSource,
  type MessagingTargetType,
} from "@neobuni/contracts";
import { Button } from "@neobuni/ui/components/button";
import { Card, CardContent } from "@neobuni/ui/components/card";
import { Input } from "@neobuni/ui/components/input";
import { Switch } from "@neobuni/ui/components/switch";
import { useForm } from "@tanstack/react-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { FormFieldBlock, FormToggleField } from "@/components/form/FormFieldBlock";
import { api } from "@/lib/api";
import { readValidationMessage, schemaValidation } from "@/lib/form-errors";
import { checkAgainst, mutableArray, parse, Schema, trimmedString } from "@/lib/schema";
import { getMessagingPlatformDescription, messagingSettingsCopy } from "./messaging-settings-copy";
import {
  createMessagingTargetDraft,
  getMessagingConfigSourceLabel,
  type MessagingTargetDraft,
  messagingTargetDraftSchema,
  stripMessagingTargetClientId,
  toMessagingTargetDrafts,
} from "./messaging-settings-model";
import { TargetsField } from "./messaging-targets-field";
import { FieldHint, getMutationErrorMessage, Section, SummaryChip } from "./shared";

interface DiscordFormValue {
  appId: string;
  botToken: string;
  enabled: boolean;
  metadata: Record<string, unknown>;
  publicKey: string;
  targets: MessagingTargetDraft[];
  webhookSecret: string;
}

interface MessagingTargetTypeOption {
  hint: string;
  label: string;
  value: MessagingTargetType;
}

const DISCORD_TARGET_TYPE_OPTIONS: MessagingTargetTypeOption[] = [
  {
    value: "channel",
    label: "Channel",
    hint: "普通频道、私信频道或 thread 都可以直接使用 channel id。",
  },
  {
    value: "topic",
    label: "Thread / Topic",
    hint: "Discord thread / forum post 本质上也是 channel id。",
  },
  {
    value: "group",
    label: "Group",
    hint: "保留给跨平台 alias 语义；Discord Phase 1 里通常直接用 channel 即可。",
  },
  {
    value: "supergroup",
    label: "Supergroup",
    hint: "保留给跨平台 alias 语义；Discord 一般不需要单独区分。",
  },
];
const DISCORD_SECTION_DESCRIPTION = getMessagingPlatformDescription("discord");

const discordFormSchema = checkAgainst(
  Schema.Struct({
    enabled: Schema.Boolean,
    botToken: trimmedString({ max: 400 }),
    appId: trimmedString({ max: 200 }),
    publicKey: trimmedString({ max: 300 }),
    webhookSecret: trimmedString({ max: 300 }),
    metadata: Schema.Record(Schema.String, Schema.Unknown),
    targets: mutableArray(messagingTargetDraftSchema).check(Schema.isMaxLength(100)),
  }),
  discordMessagingConfigInputSchema,
  (value) => ({
    ...value,
    targets: value.targets.map(stripMessagingTargetClientId),
  })
);

const fetchDiscordConfig = async () => parse(discordMessagingConfigSchema, await api.config.messaging.discord.get());

function DiscordSection() {
  const queryClient = useQueryClient();
  const { data: config, isLoading } = useQuery({
    queryKey: ["config", "messaging", "discord"],
    queryFn: fetchDiscordConfig,
  });

  if (isLoading || !config) {
    return (
      <Section description={DISCORD_SECTION_DESCRIPTION} title="Discord 集成">
        <Card size="sm">
          <CardContent className="text-muted-foreground text-sm">加载中…</CardContent>
        </Card>
      </Section>
    );
  }

  return (
    <DiscordConfigForm
      initialValue={toDiscordFormValue(config)}
      key={config.id}
      onSaved={() => {
        queryClient.invalidateQueries({
          queryKey: ["config", "messaging", "discord"],
        });
      }}
      source={config.source}
    />
  );
}

const toDiscordFormValue = (config: DiscordMessagingConfig): DiscordFormValue => ({
  enabled: config.enabled,
  botToken: config.botToken,
  appId: config.appId,
  publicKey: config.publicKey,
  webhookSecret: config.webhookSecret,
  metadata: {
    ...config.metadata,
  },
  targets: toMessagingTargetDrafts(config.targets),
});

function DiscordConfigForm({ source, initialValue, onSaved }: { source: MessagingConfigSource; initialValue: DiscordFormValue; onSaved: () => void }) {
  const [submitError, setSubmitError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async (value: DiscordFormValue) => {
      await api.config.messaging.discord.put({
        enabled: value.enabled,
        botToken: value.botToken,
        appId: value.appId,
        publicKey: value.publicKey,
        webhookSecret: value.webhookSecret,
        metadata: value.metadata,
        targets: value.targets.map(stripMessagingTargetClientId),
      });
    },
    onSuccess: onSaved,
  });

  const form = useForm({
    defaultValues: initialValue,
    ...schemaValidation(discordFormSchema),
    onSubmit: async ({ value }) => {
      setSubmitError(null);

      try {
        await save.mutateAsync(value);
      } catch (error) {
        setSubmitError(getMutationErrorMessage(error));
      }
    },
  });

  return (
    <Section description={DISCORD_SECTION_DESCRIPTION} title="Discord 集成">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <SummaryChip label="来源" value={getMessagingConfigSourceLabel(source)} />
        <SummaryChip label="发送状态" value={form.state.values.enabled ? "已启用" : "未启用"} />
        <SummaryChip label={messagingSettingsCopy.targetCountLabel} value={`${form.state.values.targets.length}`} />
      </div>

      {source === "env" ? <FieldHint>当前显示的是环境变量回退配置。保存后会切换为当前 Profile 的数据库配置，不再依赖全局 env。</FieldHint> : null}

      <FieldHint>Discord Phase 1 支持群里 `@buni`、回复 bot 消息、`/buni` slash command，以及主动发消息到已配置 target。</FieldHint>

      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          void form.handleSubmit();
        }}
      >
        <form.Field name="botToken">
          {(field) => (
            <FormFieldBlock error={field.state.meta.isTouched ? readValidationMessage(field.state.meta.errors) : null} label="Bot Token">
              <Input
                onBlur={field.handleBlur}
                onChange={(event) => field.handleChange(event.target.value)}
                placeholder="填写 Discord bot token"
                type="password"
                value={field.state.value}
              />
            </FormFieldBlock>
          )}
        </form.Field>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <form.Field name="appId">
            {(field) => (
              <FormFieldBlock error={field.state.meta.isTouched ? readValidationMessage(field.state.meta.errors) : null} label="App ID">
                <Input
                  onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value)}
                  placeholder="Discord application id"
                  value={field.state.value}
                />
              </FormFieldBlock>
            )}
          </form.Field>

          <form.Field name="publicKey">
            {(field) => (
              <FormFieldBlock error={field.state.meta.isTouched ? readValidationMessage(field.state.meta.errors) : null} label="Public Key">
                <Input
                  onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value)}
                  placeholder="用于验证 Discord interaction"
                  value={field.state.value}
                />
              </FormFieldBlock>
            )}
          </form.Field>
        </div>

        <form.Field name="webhookSecret">
          {(field) => (
            <FormFieldBlock
              error={field.state.meta.isTouched ? readValidationMessage(field.state.meta.errors) : null}
              hint="用于额外保护你的 `/v1/integrations/discord/events` 入口。"
              label="Webhook Secret（可选）"
            >
              <Input
                onBlur={field.handleBlur}
                onChange={(event) => field.handleChange(event.target.value)}
                placeholder="可选，建议填写一段随机 secret"
                type="password"
                value={field.state.value}
              />
            </FormFieldBlock>
          )}
        </form.Field>

        <form.Field name="enabled">
          {(field) => (
            <FormToggleField label="启用 Discord">
              <Switch checked={field.state.value} onCheckedChange={field.handleChange} />
            </FormToggleField>
          )}
        </form.Field>

        <form.Field name="targets">
          {(field) => (
            <TargetsField
              aliasPlaceholder="friends_server"
              createTarget={createMessagingTargetDraft}
              emptyFollowUp="Discord 频道别名"
              error={field.state.meta.isTouched ? readValidationMessage(field.state.meta.errors) : null}
              inputs={[
                {
                  key: "targetId",
                  label: messagingSettingsCopy.targetIdLabel,
                  placeholder: "Discord channel / thread id",
                },
              ]}
              labelPlaceholder="朋友群"
              onChange={field.handleChange}
              platform="discord"
              select={{
                key: "targetType",
                label: messagingSettingsCopy.targetTypeLabel,
                options: DISCORD_TARGET_TYPE_OPTIONS,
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

export { DiscordSection };
