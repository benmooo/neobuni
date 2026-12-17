import {
  type MessagingConfigSource,
  type MessagingTargetType,
  type TelegramMessagingConfig,
  telegramMessagingConfigInputSchema,
  telegramMessagingConfigSchema,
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
import { blurThenChangeValidation, readValidationMessage, validateCompositeForm } from "@/lib/form-errors";
import { checkAgainst, checkIssues, mutableArray, parse, Schema, trimmedString } from "@/lib/schema";
import { getMessagingPlatformDescription, messagingSettingsCopy } from "./messaging-settings-copy";
import {
  clientIdSchema,
  createMessagingTargetDraft,
  getMessagingConfigSourceLabel,
  type MessagingTargetFormValue,
  messagingTargetFormSchema,
  readMessageThreadIdInput,
  stripMessagingTargetClientId,
  writeMessageThreadIdMetadata,
} from "./messaging-settings-model";
import { TargetsField } from "./messaging-targets-field";
import { FieldHint, getMutationErrorMessage, Section, SummaryChip } from "./shared";

type TelegramTargetDraft = MessagingTargetFormValue & {
  clientId: string;
  messageThreadIdInput: string;
};

interface TelegramFormValue {
  appId: string;
  botToken: string;
  botUsername: string;
  enabled: boolean;
  metadata: Record<string, unknown>;
  publicKey: string;
  targets: TelegramTargetDraft[];
  webhookSecret: string;
}

interface MessagingTargetTypeOption {
  hint: string;
  label: string;
  value: MessagingTargetType;
}

const TELEGRAM_TARGET_TYPE_OPTIONS: MessagingTargetTypeOption[] = [
  { value: "group", label: "Group", hint: "普通群聊 chat id。" },
  {
    value: "supergroup",
    label: "Supergroup",
    hint: "超级群 / migrated group 的 chat id。",
  },
  {
    value: "topic",
    label: "Topic",
    hint: "同一个 supergroup 的话题；需要同时填写 chat id 和 topic thread id。",
  },
  { value: "channel", label: "Channel", hint: "Telegram channel chat id。" },
];
const TELEGRAM_SECTION_DESCRIPTION = getMessagingPlatformDescription("telegram");

const telegramTargetDraftSchema = Schema.Struct({
  ...messagingTargetFormSchema.fields,
  clientId: clientIdSchema,
  messageThreadIdInput: trimmedString({ max: 30 }),
});

const readBotUsernameInput = (metadata: Record<string, unknown>) => (typeof metadata.botUsername === "string" ? metadata.botUsername : "");

const writeBotUsernameMetadata = (metadata: Record<string, unknown>, botUsername: string) => {
  const trimmed = botUsername.trim();
  const rest = { ...metadata };
  rest.botUsername = undefined;

  return trimmed.length > 0
    ? {
        ...rest,
        botUsername: trimmed,
      }
    : rest;
};

const createTelegramTargetDraft = (input?: Partial<MessagingTargetFormValue>): TelegramTargetDraft => ({
  ...createMessagingTargetDraft(input),
  messageThreadIdInput: readMessageThreadIdInput(input?.metadata ?? {}),
});

const toTelegramTargetDrafts = (targets: TelegramMessagingConfig["targets"]) => targets.map((target) => createTelegramTargetDraft(target));

const stripTelegramTargetDraft = ({ messageThreadIdInput, ...target }: TelegramTargetDraft) => {
  const { clientId, ...targetWithoutClientId } = target;
  void clientId;
  return {
    ...stripMessagingTargetClientId({
      ...targetWithoutClientId,
      clientId: "ignored",
    }),
    metadata: writeMessageThreadIdMetadata(target.metadata, messageThreadIdInput),
  };
};

const telegramFormSchema = checkIssues(
  checkAgainst(
    Schema.Struct({
      enabled: Schema.Boolean,
      botToken: trimmedString({ max: 400 }),
      appId: trimmedString({ max: 200 }),
      publicKey: trimmedString({ max: 300 }),
      webhookSecret: trimmedString({ max: 300 }),
      metadata: Schema.Record(Schema.String, Schema.Unknown),
      botUsername: trimmedString({ max: 200 }),
      targets: mutableArray(telegramTargetDraftSchema).check(Schema.isMaxLength(100)),
    }),
    telegramMessagingConfigInputSchema,
    (value) => ({
      enabled: value.enabled,
      botToken: value.botToken,
      appId: value.appId,
      publicKey: value.publicKey,
      webhookSecret: value.webhookSecret,
      metadata: writeBotUsernameMetadata(value.metadata, value.botUsername),
      targets: value.targets.map(stripTelegramTargetDraft),
    })
  ),
  (value): Schema.FilterIssue[] =>
    value.targets.flatMap((target, index) => {
      if (target.targetType !== "topic") {
        return [];
      }

      const threadId = target.messageThreadIdInput.trim();
      if (threadId.length === 0) {
        return [
          {
            path: ["targets", index, "messageThreadIdInput"],
            issue: "Telegram topic target 需要填写 topic thread id。",
          },
        ];
      }

      return /^\d+$/.test(threadId)
        ? []
        : [
            {
              path: ["targets", index, "messageThreadIdInput"],
              issue: "Topic thread id 必须是整数。",
            },
          ];
    })
);

const fetchTelegramConfig = async () => parse(telegramMessagingConfigSchema, await api.config.messaging.telegram.get());

const toTelegramFormValue = (config: TelegramMessagingConfig): TelegramFormValue => ({
  enabled: config.enabled,
  botToken: config.botToken,
  appId: config.appId,
  publicKey: config.publicKey,
  webhookSecret: config.webhookSecret,
  metadata: {
    ...config.metadata,
  },
  botUsername: readBotUsernameInput(config.metadata),
  targets: toTelegramTargetDrafts(config.targets),
});

function TelegramSection() {
  const queryClient = useQueryClient();
  const { data: config, isLoading } = useQuery({
    queryKey: ["config", "messaging", "telegram"],
    queryFn: fetchTelegramConfig,
  });

  if (isLoading || !config) {
    return (
      <Section description={TELEGRAM_SECTION_DESCRIPTION} title="Telegram 集成">
        <Card size="sm">
          <CardContent className="text-muted-foreground text-sm">加载中…</CardContent>
        </Card>
      </Section>
    );
  }

  return (
    <TelegramConfigForm
      initialValue={toTelegramFormValue(config)}
      key={config.id}
      onSaved={() => {
        queryClient.invalidateQueries({
          queryKey: ["config", "messaging", "telegram"],
        });
      }}
      source={config.source}
    />
  );
}

function TelegramConfigForm({ source, initialValue, onSaved }: { source: MessagingConfigSource; initialValue: TelegramFormValue; onSaved: () => void }) {
  const [submitError, setSubmitError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async (value: TelegramFormValue) => {
      await api.config.messaging.telegram.put({
        enabled: value.enabled,
        botToken: value.botToken,
        appId: value.appId,
        publicKey: value.publicKey,
        webhookSecret: value.webhookSecret,
        metadata: writeBotUsernameMetadata(value.metadata, value.botUsername),
        targets: value.targets.map(stripTelegramTargetDraft),
      });
    },
    onSuccess: onSaved,
  });

  const form = useForm({
    defaultValues: initialValue,
    ...blurThenChangeValidation(({ value }: { value: TelegramFormValue }) => validateCompositeForm(telegramFormSchema, value)),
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
    <Section description={TELEGRAM_SECTION_DESCRIPTION} title="Telegram 集成">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <SummaryChip label="来源" value={getMessagingConfigSourceLabel(source)} />
        <SummaryChip label="发送状态" value={form.state.values.enabled ? "已启用" : "未启用"} />
        <SummaryChip label={messagingSettingsCopy.targetCountLabel} value={`${form.state.values.targets.length}`} />
      </div>

      {source === "env" ? <FieldHint>当前显示的是环境变量回退配置。保存后会切换为当前 Profile 的数据库配置，不再依赖全局 env。</FieldHint> : null}

      <FieldHint>Telegram Phase 1 接受 `/buni` 和 reply-to-bot 触发，兼容 privacy mode；主动发送支持群聊、频道和 topic。</FieldHint>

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
                placeholder="填写 Telegram bot token"
                type="password"
                value={field.state.value}
              />
            </FormFieldBlock>
          )}
        </form.Field>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <form.Field name="webhookSecret">
            {(field) => (
              <FormFieldBlock
                error={field.state.meta.isTouched ? readValidationMessage(field.state.meta.errors) : null}
                hint="写到 Telegram webhook header 校验上，用来保护入站事件。"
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

          <form.Field name="botUsername">
            {(field) => (
              <FormFieldBlock
                error={field.state.meta.isTouched ? readValidationMessage(field.state.meta.errors) : null}
                hint="仅用于配置说明和后续引导，不影响发送。"
                label="Bot Username（可选）"
              >
                <Input
                  onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value)}
                  placeholder="@buni_bot"
                  value={field.state.value}
                />
              </FormFieldBlock>
            )}
          </form.Field>
        </div>

        <form.Field name="enabled">
          {(field) => (
            <FormToggleField label="启用 Telegram">
              <Switch checked={field.state.value} onCheckedChange={field.handleChange} />
            </FormToggleField>
          )}
        </form.Field>

        <form.Field name="targets">
          {(field) => (
            <TargetsField
              aliasHint="以字母或数字开头，仅支持字母、数字、下划线和连字符，例如 matt_xx。显示名称请填写在 Label。"
              aliasPlaceholder="family_group"
              createTarget={createTelegramTargetDraft}
              emptyFollowUp="群聊或话题别名"
              error={field.state.meta.isTouched ? readValidationMessage(field.state.meta.errors) : null}
              inputs={[
                {
                  key: "targetId",
                  label: "Chat ID",
                  placeholder: "-1001234567890",
                },
                {
                  key: "messageThreadIdInput",
                  hint: "如果 target type 选的是 topic，这里填写 Telegram message_thread_id。",
                  label: "Topic Thread ID（仅 topic）",
                  placeholder: "42",
                },
              ]}
              labelPlaceholder="家庭群"
              onChange={field.handleChange}
              platform="telegram"
              select={{
                key: "targetType",
                label: messagingSettingsCopy.targetTypeLabel,
                options: TELEGRAM_TARGET_TYPE_OPTIONS,
              }}
              values={field.state.value}
            />
          )}
        </form.Field>

        <form.Subscribe selector={(state) => state.errors}>
          {(errors) => {
            const message = readValidationMessage(errors);
            return message ? <FieldHint tone="destructive">{message}</FieldHint> : null;
          }}
        </form.Subscribe>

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

export { TelegramSection };
