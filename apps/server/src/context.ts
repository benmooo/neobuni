import { toORPCError } from "@neobuni/api";
import type { Context as ApiContext } from "@neobuni/api/context";
import { Auth } from "@neobuni/auth";
import { Effect } from "effect";
import type { Context as HonoContext } from "hono";

import { serverRuntimeFacade } from "./runtime/server-runtime";

export interface CreateContextOptions {
  readonly context: HonoContext;
}

export const createContext = ({ context }: CreateContextOptions): Promise<ApiContext> =>
  serverRuntimeFacade.runPromise(
    Effect.gen(function* () {
      const auth = yield* Auth;
      const session = yield* auth.getSession(context.req.raw.headers);

      if (!session) {
        return {
          profile: null,
          profileId: null,
          runtime: serverRuntimeFacade,
          session: null,
          userId: null,
        } satisfies ApiContext;
      }

      const active = yield* auth.getActiveProfile(session);

      return {
        profile: active.profile,
        profileId: active.profileId,
        runtime: serverRuntimeFacade,
        session: active.session,
        userId: active.userId,
      } satisfies ApiContext;
    }).pipe(Effect.mapError(toORPCError), Effect.withSpan("http.context"))
  );

export type Context = ApiContext;
