import * as channel from "./channel-target";
import * as schedule from "./schedule";
import * as k from "./schema-kit";
export const updateScheduleInputSchema = k.struct({
  scheduleId: k.t(),
  type: k.opt(schedule.scheduleTypeSchema),
  title: k.opt(k.t(120)),
  content: k.opt(k.t(4000)),
  taskPrompt: k.opt(k.t(12_000)),
  triggerAt: k.optNul(k.iso),
  cronExpr: k.optNul(k.t(120)),
  timezone: k.opt(k.t(80)),
  status: k.opt(schedule.scheduleStatusSchema),
  toolAllowlist: k.opt(k.nul(k.list(k.t(), { max: 128 }))),
  maxSteps: k.optNul(k.int(1, 128)),
  timeoutMs: k.optNul(k.int(1, 3_600_000)),
  channelTarget: k.optNul(channel.channelTargetSchema),
  deliverToConversation: k.opt(k.bool),
  input: k.optNul(k.dict),
  blueprint: k.optNul(schedule.scheduleBlueprintSchema),
});
export const updateScheduleDef = k.tool({
  name: "update_schedule",
  description: "Update an existing scheduled agent task. Use this to change timing, task prompt, status, or tool policy.",
  inputSchema: updateScheduleInputSchema,
  outputSchema: schedule.scheduleSchema,
});
export type UpdateScheduleToolInput = k.Infer<typeof updateScheduleInputSchema>;
