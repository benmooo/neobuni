import {
  HttpDecodeError,
  HttpNetworkError,
  HttpStatusError,
  HttpTimeoutError,
  IntegrationError,
  IntegrationTimeoutError,
  ProviderError,
  ProviderRateLimitError,
  ProviderTimeoutError,
} from "@neobuni/contracts";
import { Context, Duration, Effect, Layer, Metric, Schedule, Schema } from "effect";

export type HttpRequestError = HttpNetworkError | HttpStatusError | HttpTimeoutError;

export type HttpJsonError = HttpRequestError | HttpDecodeError;

export interface HttpRequestOptions {
  readonly baseDelayMs?: number;
  readonly maxDelayMs?: number;
  readonly maxRetries?: number;
  readonly operation: string;
  readonly retryableStatuses?: readonly number[];
  readonly timeoutMs?: number;
}

export interface HttpClientShape {
  readonly json: <S extends Schema.Top>(
    schema: S,
    input: string | URL | Request,
    init?: RequestInit,
    options?: HttpRequestOptions
  ) => Effect.Effect<S["Type"], HttpJsonError, S["DecodingServices"]>;
  readonly request: (input: string | URL | Request, init?: RequestInit, options?: HttpRequestOptions) => Effect.Effect<Response, HttpRequestError>;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_BASE_DELAY_MS = 250;
const DEFAULT_MAX_DELAY_MS = 10_000;
const DEFAULT_RETRYABLE_STATUSES = [408, 425, 429, 500, 502, 503, 504] as const;

const parseRetryAfterMs = (response: Response): number | undefined => {
  const value = response.headers.get("retry-after");
  if (!value) {
    return undefined;
  }

  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.trunc(seconds * 1000);
  }

  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
};

const toNetworkError = (operation: string, cause: unknown) =>
  new HttpNetworkError({
    operation,
    message: cause instanceof Error ? cause.message : "Network request failed",
    retryable: true,
    cause,
  });

const abortableFetch = (
  fetchFn: typeof fetch,
  input: string | URL | Request,
  init: RequestInit | undefined,
  operation: string
): Effect.Effect<Response, HttpNetworkError> =>
  Effect.acquireUseRelease(
    Effect.sync(() => {
      const controller = new AbortController();
      const parent = init?.signal;
      const onAbort = () => {
        controller.abort(parent?.reason);
      };

      if (parent) {
        if (parent.aborted) {
          onAbort();
        } else {
          parent.addEventListener("abort", onAbort, { once: true });
        }
      }

      return {
        controller,
        cleanup: () => {
          parent?.removeEventListener("abort", onAbort);
        },
      };
    }),
    ({ controller }) =>
      Effect.tryPromise({
        try: () =>
          fetchFn(input, {
            ...init,
            signal: controller.signal,
          }),
        catch: (cause) => toNetworkError(operation, cause),
      }).pipe(Effect.onInterrupt(() => Effect.sync(() => controller.abort()))),
    ({ cleanup }) => Effect.sync(cleanup)
  );

const requestWithRetry = (
  fetchFn: typeof fetch,
  input: string | URL | Request,
  init: RequestInit | undefined,
  options: HttpRequestOptions
): Effect.Effect<Response, HttpRequestError> => {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
  const maxDelayMs = options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS;
  const retryableStatuses = new Set(options.retryableStatuses ?? DEFAULT_RETRYABLE_STATUSES);

  const attempt = abortableFetch(fetchFn, input, init, options.operation)
    .pipe(
      Effect.flatMap((response) => {
        if (response.ok) {
          return Effect.succeed(response);
        }

        const retryAfterMs = parseRetryAfterMs(response);
        return Effect.tryPromise({
          try: () => response.text(),
          catch: (cause) => toNetworkError(options.operation, cause),
        }).pipe(
          Effect.catchTag("HttpNetworkError", (error) => Effect.logDebug("Failed to read error response body", error).pipe(Effect.as(""))),
          Effect.flatMap((body) =>
            Effect.fail(
              new HttpStatusError({
                operation: options.operation,
                status: response.status,
                message: `Request failed with status ${response.status}`,
                body: body.slice(0, 1000),
                retryAfterMs,
                retryable: retryableStatuses.has(response.status),
              })
            )
          )
        );
      })
    )
    .pipe(
      Effect.timeoutOrElse({
        duration: Duration.millis(timeoutMs),
        orElse: () =>
          Effect.fail(
            new HttpTimeoutError({
              operation: options.operation,
              message: `Request timed out after ${timeoutMs}ms`,
              timeoutMs,
            })
          ),
      })
    );

  const backoff = Schedule.min([Schedule.exponential(Duration.millis(baseDelayMs)), Schedule.spaced(Duration.millis(maxDelayMs))]).pipe(Schedule.jittered);

  return Effect.retry(attempt, {
    schedule: backoff,
    times: maxRetries,
    while: (error) => (error instanceof HttpStatusError ? error.retryable : error instanceof HttpNetworkError ? error.retryable : true),
  });
};

const decodeResponseJson = <S extends Schema.Top>(
  schema: S,
  response: Response,
  operation: string
): Effect.Effect<S["Type"], HttpDecodeError, S["DecodingServices"]> =>
  Effect.tryPromise({
    try: () => response.json(),
    catch: (cause) =>
      new HttpDecodeError({
        operation,
        message: "Response body is not valid JSON",
        cause,
      }),
  }).pipe(
    Effect.flatMap((payload) =>
      Schema.decodeUnknownEffect(schema)(payload).pipe(
        Effect.mapError(
          (cause) =>
            new HttpDecodeError({
              operation,
              message: `${operation}: response did not match schema`,
              cause,
            })
        )
      )
    )
  );

const httpRequestsTotal = Metric.counter("neobuni_http_requests_total");
const httpErrorsTotal = Metric.counter("neobuni_http_errors_total");

const makeHttpClient = (request: HttpClientShape["request"]): HttpClientShape => ({
  request: (input, init, options) =>
    request(input, init, options).pipe(
      Effect.tap(() => Metric.update(httpRequestsTotal, 1)),
      Effect.tapError(() => Metric.update(httpErrorsTotal, 1)),
      Effect.withSpan("http.request", {
        attributes: {
          operation: options?.operation ?? "http.request",
          method: init?.method ?? "GET",
        },
      }),
      Effect.annotateLogs({ httpOperation: options?.operation ?? "http.request" })
    ),
  json: <S extends Schema.Top>(
    schema: S,
    input: string | URL | Request,
    init?: RequestInit,
    options?: HttpRequestOptions
  ): Effect.Effect<S["Type"], HttpJsonError, S["DecodingServices"]> =>
    Effect.gen(function* () {
      const operation = options?.operation ?? "http.json";
      const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      const response = yield* request(input, init, options);
      return yield* decodeResponseJson(schema, response, operation).pipe(
        Effect.timeoutOrElse({
          duration: Duration.millis(timeoutMs),
          orElse: () =>
            Effect.fail(
              new HttpTimeoutError({
                operation,
                message: `Response body timed out after ${timeoutMs}ms`,
                timeoutMs,
              })
            ),
        })
      );
    }).pipe(Effect.withSpan("http.json", { attributes: { operation: options?.operation ?? "http.json" } })),
});

export class HttpClient extends Context.Service<HttpClient, HttpClientShape>()("@neobuni/server/HttpClient") {
  static readonly layerFromFetch = (fetchFn: typeof fetch = fetch): Layer.Layer<HttpClient> =>
    Layer.succeed(
      HttpClient,
      HttpClient.of(makeHttpClient((input, init, options) => requestWithRetry(fetchFn, input, init, options ?? { operation: "http.request" })))
    );

  static readonly layer = HttpClient.layerFromFetch();

  static readonly layerTest = (handler: { readonly request?: HttpClientShape["request"] }): Layer.Layer<HttpClient> =>
    Layer.succeed(
      HttpClient,
      HttpClient.of(
        makeHttpClient(
          handler.request ??
            (() =>
              Effect.fail(
                new HttpNetworkError({
                  operation: "test.http",
                  message: "HttpClient test handler not configured",
                  retryable: false,
                })
              ))
        )
      )
    );
}

export const toProviderError =
  (provider: string, operation: string) =>
  (error: HttpJsonError): ProviderError | ProviderTimeoutError | ProviderRateLimitError => {
    if (error instanceof HttpTimeoutError) {
      return new ProviderTimeoutError({
        provider,
        operation,
        message: error.message,
        timeoutMs: error.timeoutMs,
        cause: error,
      });
    }

    if (error instanceof HttpStatusError) {
      if (error.status === 429) {
        return new ProviderRateLimitError({
          provider,
          operation,
          message: error.message,
          retryAfterMs: error.retryAfterMs,
          cause: error,
        });
      }

      return new ProviderError({
        provider,
        operation,
        message: error.message,
        status: error.status,
        retryable: error.retryable,
        cause: error,
      });
    }

    return new ProviderError({
      provider,
      operation,
      message: error.message,
      retryable: error instanceof HttpDecodeError ? false : error.retryable,
      cause: error,
    });
  };

export const toIntegrationError =
  (integration: string, operation: string) =>
  (error: HttpJsonError): IntegrationError | IntegrationTimeoutError => {
    if (error instanceof HttpTimeoutError) {
      return new IntegrationTimeoutError({
        integration,
        operation,
        message: error.message,
        timeoutMs: error.timeoutMs,
        cause: error,
      });
    }

    if (error instanceof HttpStatusError) {
      return new IntegrationError({
        integration,
        operation,
        message: error.message,
        status: error.status,
        retryable: error.retryable,
        cause: error,
      });
    }

    return new IntegrationError({
      integration,
      operation,
      message: error.message,
      retryable: error instanceof HttpDecodeError ? false : error.retryable,
      cause: error,
    });
  };
