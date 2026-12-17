import type { MessagingConfigSource, MessagingTargetType } from "@neobuni/contracts";
import { Schema } from "effect";

const targetAliasSchema = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(80)).check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/, {
    message: "Alias must start with a letter or number and only contain letters, numbers, underscores, or hyphens.",
  })
);
const targetLabelSchema = Schema.Trim.check(Schema.isMaxLength(120));
const targetIdSchema = Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(200));
const clientIdSchema = Schema.NonEmptyString;

const messagingTargetFormSchema = Schema.Struct({
  alias: targetAliasSchema,
  label: targetLabelSchema,
  targetType: Schema.Literals(["channel", "group", "supergroup", "topic"]),
  targetId: targetIdSchema,
  enabled: Schema.Boolean,
  metadata: Schema.Record(Schema.String, Schema.Unknown),
});

const messagingTargetDraftSchema = Schema.Struct({
  ...messagingTargetFormSchema.fields,
  clientId: clientIdSchema,
});

type MessagingTargetFormValue = typeof messagingTargetFormSchema.Type;
type MessagingTargetDraft = typeof messagingTargetDraftSchema.Type;

const cloneMetadata = (metadata?: Record<string, unknown>) => ({
  ...metadata,
});

const createMessagingTargetDraft = (input?: Partial<MessagingTargetFormValue>): MessagingTargetDraft => ({
  clientId: crypto.randomUUID(),
  alias: input?.alias ?? "",
  label: input?.label ?? "",
  targetType: input?.targetType ?? "channel",
  targetId: input?.targetId ?? "",
  enabled: input?.enabled ?? true,
  metadata: cloneMetadata(input?.metadata),
});

const toMessagingTargetDrafts = (targets: readonly MessagingTargetFormValue[]) => targets.map((target) => createMessagingTargetDraft(target));

const stripClientId = <T extends { readonly clientId: string }>({ clientId: _clientId, ...target }: T) => target;

const stripMessagingTargetClientId = (target: MessagingTargetDraft): MessagingTargetFormValue => {
  const rest = stripClientId(target);
  return { ...rest, metadata: cloneMetadata(rest.metadata) };
};

const updateItemAtIndex = <T>(items: readonly T[], index: number, updater: (item: T) => T) =>
  items.map((item, currentIndex) => (currentIndex === index ? updater(item) : item));

const removeItemAtIndex = <T>(items: readonly T[], index: number) => items.filter((_, currentIndex) => currentIndex !== index);

const getMessagingConfigSourceLabel = (source: MessagingConfigSource) => {
  if (source === "database") {
    return "数据库";
  }
  if (source === "env") {
    return "环境变量回退";
  }
  return "未配置";
};

const readMessageThreadIdInput = (metadata: Record<string, unknown>) => {
  const value = metadata.messageThreadId;

  if (typeof value === "number" && Number.isInteger(value)) {
    return `${value}`;
  }

  if (typeof value === "string" && /^\d+$/.test(value)) {
    return value;
  }

  return "";
};

const omitMessageThreadId = (metadata: Record<string, unknown>) => {
  const { messageThreadId: _messageThreadId, ...rest } = metadata;
  return rest;
};

const writeMessageThreadIdMetadata = (metadata: Record<string, unknown>, messageThreadIdInput: string) => {
  const trimmed = messageThreadIdInput.trim();

  if (!/^\d+$/.test(trimmed)) {
    return omitMessageThreadId(metadata);
  }

  return {
    ...omitMessageThreadId(metadata),
    messageThreadId: Number(trimmed),
  };
};

export type { MessagingTargetDraft, MessagingTargetFormValue, MessagingTargetType };
export {
  clientIdSchema,
  createMessagingTargetDraft,
  getMessagingConfigSourceLabel,
  messagingTargetDraftSchema,
  messagingTargetFormSchema,
  readMessageThreadIdInput,
  removeItemAtIndex,
  stripClientId,
  stripMessagingTargetClientId,
  targetAliasSchema,
  targetIdSchema,
  targetLabelSchema,
  toMessagingTargetDrafts,
  updateItemAtIndex,
  writeMessageThreadIdMetadata,
};
