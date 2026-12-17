import * as channel from "./channel-target";
import * as schedule from "./schedule";
import * as k from "./schema-kit";
export const createScheduleInputSchema = k.struct({
  type: k.dflt(schedule.scheduleTypeSchema, "monitor"),
  title: k.t(120),
  content: k.opt(k.t(4000)),
  taskPrompt: k.t(12_000),
  triggerAt: k.optNul(k.iso),
  cronExpr: k.optNul(k.t(120)),
  timezone: k.opt(k.t(80)),
  toolAllowlist: k.opt(k.nul(k.list(k.t(), { max: 128 }))),
  maxSteps: k.optNul(k.int(1, 128)),
  timeoutMs: k.optNul(k.int(1, 3_600_000)),
  channelTarget: k.optNul(channel.channelTargetSchema),
  deliverToConversation: k.opt(k.bool),
  input: k.optNul(k.dict),
});
export const createScheduleOutputSchema = k.struct({
  scheduleId: k.t(),
  status: schedule.scheduleStatusSchema,
  type: schedule.scheduleTypeSchema,
  triggerAt: k.nul(k.iso),
  cronExpr: k.nul(k.up(120)),
  timezone: k.t(80),
  blueprint: k.nul(schedule.scheduleBlueprintSchema),
});
export const createScheduleDef = k.tool({
  name: "create_schedule",
  description:
    "Create a generic scheduled agent task. Use this when the user wants Buni to run a future or recurring task automatically from a prompt and tool policy.",
  inputSchema: createScheduleInputSchema,
  outputSchema: createScheduleOutputSchema,
});
export type CreateScheduleInput = k.Infer<typeof createScheduleInputSchema>;
export type CreateScheduleOutput = k.Infer<typeof createScheduleOutputSchema>;
