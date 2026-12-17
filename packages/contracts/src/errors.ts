import { Schema } from "effect";

export class ValidationError extends Schema.TaggedError<ValidationError>()("ValidationError", {
  message: Schema.String,
  issues: Schema.optional(Schema.Unknown),
}) {}

export class UnauthorizedError extends Schema.TaggedError<UnauthorizedError>()("UnauthorizedError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

export class ForbiddenError extends Schema.TaggedError<ForbiddenError>()("ForbiddenError", { message: Schema.String }) {}

export class NoActiveProfileError extends Schema.TaggedError<NoActiveProfileError>()("NoActiveProfileError", { message: Schema.String }) {}

export class NotFoundError extends Schema.TaggedError<NotFoundError>()("NotFoundError", {
  resource: Schema.String,
  identifier: Schema.optional(Schema.String),
  message: Schema.String,
}) {}

export class ConflictError extends Schema.TaggedError<ConflictError>()("ConflictError", {
  resource: Schema.optional(Schema.String),
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

export class DbError extends Schema.TaggedError<DbError>()("DbError", {
  operation: Schema.String,
  cause: Schema.Defect(),
  message: Schema.optional(Schema.String),
}) {}

export class AdapterError extends Schema.TaggedError<AdapterError>()("AdapterError", {
  operation: Schema.String,
  cause: Schema.Defect(),
  message: Schema.optional(Schema.String),
}) {}

export class ProviderError extends Schema.TaggedError<ProviderError>()("ProviderError", {
  provider: Schema.String,
  operation: Schema.String,
  message: Schema.String,
  status: Schema.optional(Schema.Number),
  retryable: Schema.Boolean,
  cause: Schema.optional(Schema.Defect()),
}) {}

export class ProviderTimeoutError extends Schema.TaggedError<ProviderTimeoutError>()("ProviderTimeoutError", {
  provider: Schema.String,
  operation: Schema.String,
  message: Schema.String,
  timeoutMs: Schema.optional(Schema.Number),
  cause: Schema.optional(Schema.Defect()),
}) {}

export class ProviderRateLimitError extends Schema.TaggedError<ProviderRateLimitError>()("ProviderRateLimitError", {
  provider: Schema.String,
  operation: Schema.String,
  message: Schema.String,
  retryAfterMs: Schema.optional(Schema.Number),
  cause: Schema.optional(Schema.Defect()),
}) {}

export class IntegrationError extends Schema.TaggedError<IntegrationError>()("IntegrationError", {
  integration: Schema.String,
  operation: Schema.String,
  message: Schema.String,
  status: Schema.optional(Schema.Number),
  retryable: Schema.Boolean,
  cause: Schema.optional(Schema.Defect()),
}) {}

export class IntegrationTimeoutError extends Schema.TaggedError<IntegrationTimeoutError>()("IntegrationTimeoutError", {
  integration: Schema.String,
  operation: Schema.String,
  message: Schema.String,
  timeoutMs: Schema.optional(Schema.Number),
  cause: Schema.optional(Schema.Defect()),
}) {}

export class ScheduleConflictError extends Schema.TaggedError<ScheduleConflictError>()("ScheduleConflictError", {
  scheduleId: Schema.String,
  scheduledFor: Schema.String,
  message: Schema.String,
}) {}

export class HttpNetworkError extends Schema.TaggedError<HttpNetworkError>()("HttpNetworkError", {
  operation: Schema.String,
  message: Schema.String,
  retryable: Schema.Boolean,
  cause: Schema.optional(Schema.Defect()),
}) {}

export class HttpTimeoutError extends Schema.TaggedError<HttpTimeoutError>()("HttpTimeoutError", {
  operation: Schema.String,
  message: Schema.String,
  timeoutMs: Schema.Number,
  cause: Schema.optional(Schema.Defect()),
}) {}

export class HttpStatusError extends Schema.TaggedError<HttpStatusError>()("HttpStatusError", {
  operation: Schema.String,
  status: Schema.Number,
  message: Schema.String,
  body: Schema.optional(Schema.String),
  retryAfterMs: Schema.optional(Schema.Number),
  retryable: Schema.Boolean,
  cause: Schema.optional(Schema.Defect()),
}) {}

export class HttpDecodeError extends Schema.TaggedError<HttpDecodeError>()("HttpDecodeError", {
  operation: Schema.String,
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

export class AuthError extends Schema.TaggedError<AuthError>()("AuthError", {
  operation: Schema.String,
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

export class WorkerTickTimeoutError extends Schema.TaggedError<WorkerTickTimeoutError>()("WorkerTickTimeoutError", {
  worker: Schema.String,
  message: Schema.String,
  timeoutMs: Schema.Number,
}) {}

export class ProviderStreamTimeoutError extends Schema.TaggedError<ProviderStreamTimeoutError>()("ProviderStreamTimeoutError", {
  message: Schema.String,
  timeoutMs: Schema.Number,
}) {}

export class TaskRunTimeoutError extends Schema.TaggedError<TaskRunTimeoutError>()("TaskRunTimeoutError", {
  taskRunId: Schema.String,
  message: Schema.String,
  timeoutMs: Schema.Number,
}) {}
