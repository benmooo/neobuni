import { WorkerTickTimeoutError } from "@neobuni/contracts";
import { Cause, Duration, Effect, Metric, Schedule } from "effect";

const workerTicksTotal = Metric.counter("neobuni_worker_ticks_total");
const workerTickFailuresTotal = Metric.counter("neobuni_worker_tick_failures_total");

export const workerBackoffSchedule = Schedule.min([Schedule.exponential(Duration.millis(250)), Schedule.spaced(Duration.seconds(10))]).pipe(Schedule.jittered);

export const workerRepeatSchedule = (tickMs: number) => Schedule.spaced(Duration.millis(tickMs)).pipe(Schedule.jittered);

const DEFAULT_WORKER_TICK_TIMEOUT_MS = 30 * 60_000;

export const runWorkerTick = <R>(
  name: string,
  tick: Effect.Effect<void, unknown, R>,
  timeoutMs = DEFAULT_WORKER_TICK_TIMEOUT_MS
): Effect.Effect<void, never, R> =>
  tick.pipe(
    Effect.timeoutOrElse({
      duration: Duration.millis(timeoutMs),
      orElse: () => Effect.fail(new WorkerTickTimeoutError({ worker: name, timeoutMs, message: `Worker tick timed out after ${timeoutMs}ms` })),
    }),
    Effect.retry({
      schedule: workerBackoffSchedule,
      times: 3,
      while: () => true,
    }),
    Effect.tap(() => Metric.update(workerTicksTotal, 1)),
    Effect.catchCause((cause) =>
      Effect.logError(`[buni/${name}] tick failed`, Cause.pretty(cause)).pipe(Effect.andThen(Metric.update(workerTickFailuresTotal, 1)))
    ),
    Effect.annotateLogs({ worker: name }),
    Effect.withSpan(`worker.${name}.tick`)
  );

export const runWorkerLoop = <R>(options: {
  readonly name: string;
  readonly tickMs: number;
  readonly tick: Effect.Effect<void, unknown, R>;
  readonly tickTimeoutMs?: number;
}): Effect.Effect<void, never, R> => {
  const loop = Effect.repeat(
    Effect.gen(function* () {
      yield* Effect.logDebug(`[buni/${options.name}] tick`);
      yield* runWorkerTick(options.name, options.tick, options.tickTimeoutMs);
    }),
    workerRepeatSchedule(options.tickMs)
  );

  return Effect.gen(function* () {
    yield* Effect.logInfo(`[buni/${options.name}] started tickMs=${options.tickMs}`);
    yield* loop;
  }).pipe(Effect.annotateLogs({ worker: options.name }), Effect.withSpan(`worker.${options.name}.loop`));
};
