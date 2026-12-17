import * as k from "./schema-kit";
export const deleteScheduleInputSchema = k.struct({
  scheduleId: k.t(),
});
export const deleteScheduleOutputSchema = k.struct({
  scheduleId: k.t(),
  deleted: k.bool,
});
export const deleteScheduleDef = k.tool({
  name: "delete_schedule",
  description: "Delete a scheduled task blueprint. Use this when the user asks to remove a schedule entirely.",
  inputSchema: deleteScheduleInputSchema,
  outputSchema: deleteScheduleOutputSchema,
});
