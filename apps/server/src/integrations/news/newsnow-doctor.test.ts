import { describe, expect, it } from "@effect/vitest";
import { Effect, Ref } from "effect";

import { runWithConcurrency } from "./newsnow-doctor";

describe("newsnow doctor", () => {
  it.effect("preserves source order while limiting concurrent probes", () =>
    Effect.gen(function* () {
      const inFlight = yield* Ref.make(0);
      const maxInFlight = yield* Ref.make(0);
      const result = yield* runWithConcurrency({
        items: ["first", "second", "third", "fourth"],
        concurrency: 2,
        run: (item) =>
          Effect.gen(function* () {
            yield* Ref.update(inFlight, (value) => value + 1);
            const current = yield* Ref.get(inFlight);
            yield* Ref.update(maxInFlight, (value) => Math.max(value, current));
            yield* Effect.yieldNow;
            yield* Ref.update(inFlight, (value) => value - 1);
            return item.toUpperCase();
          }),
      });
      expect(result).toEqual(["FIRST", "SECOND", "THIRD", "FOURTH"]);
      expect(yield* Ref.get(maxInFlight)).toBe(2);
    })
  );
});
