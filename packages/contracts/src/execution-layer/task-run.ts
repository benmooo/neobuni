import * as k from "./schema-kit";
export const taskRunStatusSchema = k.csv("queued,claimed,running,succeeded,failed,retry_scheduled,cancelled");
export const taskRunToolPolicySchema = k.struct({
  toolAllowlist: k.dflt(k.nul(k.list(k.t(), { max: 128 })), null),
  timeoutMs: k.dflt(k.nul(k.int(1, 3_600_000)), null),
  maxSteps: k.dflt(k.nul(k.int(1, 128)), null),
});
export const scheduledTaskActionProjectionSchema = k.struct({
  operation: k.literal("scheduled_task_execution"),
  idempotencyKey: k.t(256),
  scheduleId: k.t(),
  scheduledFor: k.iso,
  promptSnapshot: k.t(),
  toolPolicySnapshot: k.nul(taskRunToolPolicySchema),
  inputSnapshot: k.nul(k.dict),
  requiresExternalReconciliation: k.bool,
});
export const taskRunSchema = k.struct({
  id: k.t(),
  profileId: k.t(),
  scheduleId: k.t(),
  status: taskRunStatusSchema,
  scheduledFor: k.iso,
  promptSnapshot: k.t(),
  toolPolicySnapshot: k.nul(taskRunToolPolicySchema),
  inputSnapshot: k.nul(k.dict),
  attempt: k.int(0),
  maxAttempts: k.posInt,
  leaseOwner: k.nul(k.t()),
  leaseExpiresAt: k.nul(k.iso),
  heartbeatAt: k.nul(k.iso),
  nextRetryAt: k.nul(k.iso),
  runtimeTurnId: k.nul(k.t()),
  result: k.nul(k.dict),
  error: k.nul(k.dict),
  createdAt: k.iso,
  startedAt: k.nul(k.iso),
  finishedAt: k.nul(k.iso),
  updatedAt: k.iso,
});
export type TaskRun = k.Infer<typeof taskRunSchema>;
export type TaskRunStatus = k.Infer<typeof taskRunStatusSchema>;
export type TaskRunToolPolicy = k.Infer<typeof taskRunToolPolicySchema>;
export type ScheduledTaskActionProjection = k.Infer<typeof scheduledTaskActionProjectionSchema>;
