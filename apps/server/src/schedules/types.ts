import type { FeishuReceiveIdType } from "@neobuni/contracts";
import { feishuReceiveIdTypeSchema, isoDateTimeString, optional, Schema, trimmedString } from "@neobuni/contracts";
import { Option } from "effect";

const nonEmptyStringSchema = trimmedString({ min: 1 });
const scheduleChatDeliveryStateSchema = Schema.Struct({
  messageId: optional(nonEmptyStringSchema),
  deliveredAt: optional(isoDateTimeString),
});
const scheduleFeishuDeliveryStateSchema = Schema.Struct({
  targetAlias: optional(Schema.NullOr(nonEmptyStringSchema)),
  receiveIdType: optional(feishuReceiveIdTypeSchema),
  receiveId: optional(nonEmptyStringSchema),
  messageId: optional(Schema.NullOr(nonEmptyStringSchema)),
  deliveredAt: optional(isoDateTimeString),
});
const scheduleDeliveryStateSchema = Schema.Struct({
  chat: optional(scheduleChatDeliveryStateSchema),
  feishu: optional(scheduleFeishuDeliveryStateSchema),
});
type ScheduleChatDeliveryState = typeof scheduleChatDeliveryStateSchema.Type;
type ScheduleFeishuDeliveryState = typeof scheduleFeishuDeliveryStateSchema.Type;
type ScheduleDeliveryState = typeof scheduleDeliveryStateSchema.Type;

const decodeNonEmpty = Schema.decodeUnknownOption(nonEmptyStringSchema);
const decodeDeliveryState = Schema.decodeUnknownOption(scheduleDeliveryStateSchema);
const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const readString = (value: unknown) => Option.getOrElse(decodeNonEmpty(value), () => null);
const readScheduleDeliveryState = (metadata: Record<string, unknown>): ScheduleDeliveryState =>
  Option.getOrElse(decodeDeliveryState(metadata.delivery), () => ({}));
const readConversationId = (metadata: Record<string, unknown>) => readString(metadata.conversationId);
const readLocalDisplay = (metadata: Record<string, unknown>) => readString(metadata.localDisplay);
const readFeishuTargetAlias = (metadata: Record<string, unknown>) => readString(metadata.feishuTargetAlias);
const withChatDeliveryState = (metadata: Record<string, unknown>, chat: ScheduleChatDeliveryState) => ({
  ...metadata,
  delivery: { ...readScheduleDeliveryState(metadata), chat },
});
const withFeishuDeliveryState = (metadata: Record<string, unknown>, feishu: ScheduleFeishuDeliveryState) => ({
  ...metadata,
  delivery: { ...readScheduleDeliveryState(metadata), feishu },
});
const clearScheduleDeliveryState = (metadata: Record<string, unknown>) => ({
  ...metadata,
  delivery: undefined,
});

interface ReminderFeishuTarget {
  receiveId?: string;
  receiveIdType?: FeishuReceiveIdType;
  targetAlias: string | null;
}

const resolveReminderFeishuTarget = (input: {
  metadata: Record<string, unknown>;
  availableTargets: Array<{ alias: string; receiveIdType: FeishuReceiveIdType }>;
}): ReminderFeishuTarget | null => {
  const deliveryState = readScheduleDeliveryState(input.metadata);
  const explicitAlias = readFeishuTargetAlias(input.metadata) ?? deliveryState.feishu?.targetAlias;
  const explicitReceiveIdType = deliveryState.feishu?.receiveIdType;
  const explicitReceiveId = deliveryState.feishu?.receiveId;
  if (explicitAlias) {
    const target = input.availableTargets.find((item) => item.alias === explicitAlias);
    return target ? { targetAlias: explicitAlias, receiveIdType: target.receiveIdType } : null;
  }
  if (explicitReceiveIdType && explicitReceiveId) {
    return { targetAlias: null, receiveIdType: explicitReceiveIdType, receiveId: explicitReceiveId };
  }
  if (input.availableTargets.length === 1) {
    const [target] = input.availableTargets;
    return target ? { targetAlias: target.alias, receiveIdType: target.receiveIdType } : null;
  }
  return null;
};

export type { ReminderFeishuTarget, ScheduleChatDeliveryState, ScheduleDeliveryState, ScheduleFeishuDeliveryState };
export {
  asRecord,
  clearScheduleDeliveryState,
  readConversationId,
  readFeishuTargetAlias,
  readLocalDisplay,
  readScheduleDeliveryState,
  resolveReminderFeishuTarget,
  scheduleChatDeliveryStateSchema,
  scheduleDeliveryStateSchema,
  scheduleFeishuDeliveryStateSchema,
  withChatDeliveryState,
  withFeishuDeliveryState,
};
