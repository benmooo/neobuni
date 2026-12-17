import * as schedule from "./schedule";
import * as k from "./schema-kit";
export const listSchedulesInputSchema = k.struct({
  types: k.opt(k.list(schedule.scheduleTypeSchema, { min: 1, max: 3 })),
  statuses: k.opt(k.list(schedule.scheduleStatusSchema, { min: 1, max: 4 })),
  upcomingOnly: k.opt(k.bool),
  limit: k.opt(k.int(1, 100)),
});
export const listSchedulesOutputSchema = k.struct({
  referenceNow: k.iso,
  count: k.int(0),
  items: k.list(
    k.struct({
      id: k.t(),
      type: schedule.scheduleTypeSchema,
      status: schedule.scheduleStatusSchema,
      title: k.t(),
      content: k.t(),
      triggerAt: k.nul(k.iso),
      cronExpr: k.nul(k.up(120)),
      timezone: k.t(80),
      lastTriggeredAt: k.nul(k.iso),
      deliveredAt: k.nul(k.iso),
      createdAt: k.iso,
      updatedAt: k.iso,
    })
  ),
});
export const listSchedulesDef = k.tool({
  name: "list_schedules",
  description:
    "List the user's current schedules, reminders, alarms, or monitors. Use this when the user asks what reminders or scheduled items currently exist.",
  inputSchema: listSchedulesInputSchema,
  outputSchema: listSchedulesOutputSchema,
});
export type ListSchedulesInput = k.Infer<typeof listSchedulesInputSchema>;
export type ListSchedulesOutput = k.Infer<typeof listSchedulesOutputSchema>;
