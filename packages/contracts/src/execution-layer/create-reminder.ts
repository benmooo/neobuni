import * as schedule from "./schedule";
import * as k from "./schema-kit";
export const createReminderInputSchema = k.struct({
  title: k.t(),
  content: k.t(),
  triggerAt: k.iso,
  timezone: k.opt(k.t(80)),
});
export const createReminderDef = k.tool({
  name: "create_reminder",
  description:
    "Create a reminder in the user's schedule. Provide the final absolute triggerAt yourself. If you need an authoritative current time before reasoning about relative dates or times, call now first.",
  inputSchema: createReminderInputSchema,
  outputSchema: k.struct({
    scheduleId: k.str,
    created: k.bool,
    triggerAt: k.iso,
    timezone: k.str,
    localDisplay: k.str,
    blueprint: k.optNul(schedule.scheduleBlueprintSchema),
    note: k.opt(k.str),
  }),
});
