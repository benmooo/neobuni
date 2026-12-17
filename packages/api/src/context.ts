import type { Session } from "@neobuni/auth";
import type { Profile } from "@neobuni/contracts";
import type { Effect } from "effect";

export interface EffectRuntime {
  readonly runPromise: <A, E, R>(effect: Effect.Effect<A, E, R>) => Promise<A>;
}

export interface Context {
  readonly profile: Profile | null;
  readonly profileId: string | null;
  readonly runtime: EffectRuntime;
  readonly session: Session | null;
  readonly userId: string | null;
}
