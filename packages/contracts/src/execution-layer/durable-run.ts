import * as k from "./schema-kit";
export const durableRunStatusSchema = k.csv("queued,claimed,running,succeeded,failed,retry_scheduled,cancelled");
export const durableRunLeaseSchema = k.struct({
  leaseOwner: k.nul(k.t()),
  leaseExpiresAt: k.nul(k.iso),
});
export const durableRunStateSchema = k.struct({
  status: durableRunStatusSchema,
  attempt: k.int(0),
  maxAttempts: k.posInt,
  leaseExpiresAt: k.nul(k.iso),
  nextRetryAt: k.nul(k.iso),
});
export type DurableRunLease = k.Infer<typeof durableRunLeaseSchema>;
export type DurableRunState = k.Infer<typeof durableRunStateSchema>;
export type DurableRunStatus = k.Infer<typeof durableRunStatusSchema>;
