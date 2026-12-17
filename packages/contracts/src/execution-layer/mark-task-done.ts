import * as memory from "../cognition-layer/memory";
import * as k from "./schema-kit";
export const markTaskDoneInputSchema = k.struct({
  memoryId: k.t(),
  resolutionNote: k.opt(k.t(1000)),
});
export const markTaskDoneDef = k.tool({
  name: "mark_task_done",
  description: "Mark a stored task memory as completed when the user says the commitment is finished or no longer open.",
  inputSchema: markTaskDoneInputSchema,
  outputSchema: k.struct({
    completed: k.bool,
    task: memory.memorySchema,
    note: k.opt(k.str),
  }),
});
