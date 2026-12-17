import { Effect } from "effect";

const runWithConcurrency = <A, B, E, R>(input: {
  items: readonly A[];
  concurrency: number;
  run: (item: A) => Effect.Effect<B, E, R>;
}): Effect.Effect<B[], E, R> =>
  Effect.forEach(input.items, input.run, {
    concurrency: Math.max(1, Math.trunc(input.concurrency)),
  });

interface NewsNowDoctorResult {
  error: string | null;
  itemCount: number;
  sourceId: string;
  sourceName: string;
  status: "ok" | "error";
}

interface NewsNowDoctorSummary {
  failedCount: number;
  results: NewsNowDoctorResult[];
  sourceCount: number;
}

export type { NewsNowDoctorResult, NewsNowDoctorSummary };
export { runWithConcurrency };
