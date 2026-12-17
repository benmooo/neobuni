import * as channel from "./channel-target";
import * as k from "./schema-kit";
export const scheduleTypeSchema = k.csv("reminder,alarm,monitor");
export const scheduleStatusSchema = k.csv("active,paused,completed,cancelled");
export const scheduleDeliveryIntentSchema = k.struct({
  conversationId: k.dflt(k.nul(k.t()), null),
  channelTarget: k.dflt(k.nul(channel.channelTargetSchema), null),
});
export const scheduleBlueprintSchema = k.struct({
  version: k.literal(1),
  prompt: k.t(12_000),
  toolAllowlist: k.dflt(k.nul(k.list(k.t(), { max: 128 })), null),
  maxSteps: k.dflt(k.nul(k.int(1, 128)), null),
  timeoutMs: k.dflt(k.nul(k.int(1, 3_600_000)), null),
  deliveryIntent: k.dflt(k.nul(scheduleDeliveryIntentSchema), null),
  input: k.dflt(k.nul(k.dict), null),
});
const createFields = {
  type: scheduleTypeSchema,
  title: k.t(120),
  content: k.t(4000),
  triggerAt: k.dflt(k.nul(k.iso), null),
  cronExpr: k.dflt(k.nul(k.up(120)), null),
  timezone: k.dflt(k.t(80), "UTC"),
  metadata: k.dflt(k.dict, {}),
  blueprint: k.optNul(scheduleBlueprintSchema),
};
export const scheduleCreateSchema = k.struct(createFields);
export const scheduleUpdateSchema = k.struct({
  type: k.opt(scheduleTypeSchema),
  title: k.opt(k.t(120)),
  content: k.opt(k.t(4000)),
  triggerAt: k.optNul(k.iso),
  cronExpr: k.optNul(k.up(120)),
  timezone: k.opt(k.t(80)),
  metadata: k.opt(k.dict),
  blueprint: k.optNul(scheduleBlueprintSchema),
  status: k.opt(scheduleStatusSchema),
});
export const scheduleSchema = k.struct({
  ...createFields,
  id: k.str,
  profileId: k.str,
  status: scheduleStatusSchema,
  lastTriggeredAt: k.nul(k.iso),
  deliveredAt: k.nul(k.iso),
  lastMaterializedAt: k.optNul(k.iso),
  createdAt: k.iso,
  updatedAt: k.iso,
});
export type ScheduleCreateInput = k.Infer<typeof scheduleCreateSchema>;
export type ScheduleUpdateInput = k.Infer<typeof scheduleUpdateSchema>;
export type Schedule = k.Infer<typeof scheduleSchema>;
