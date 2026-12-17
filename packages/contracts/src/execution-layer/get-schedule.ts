import * as schedule from "./schedule";
import * as k from "./schema-kit";
export const getScheduleInputSchema = k.struct({
  scheduleId: k.t(),
});
export const getScheduleDef = k.tool({
  name: "get_schedule",
  description: "Get one schedule by id. Use this when the user asks for the details of a specific scheduled task.",
  inputSchema: getScheduleInputSchema,
  outputSchema: schedule.scheduleSchema,
});
