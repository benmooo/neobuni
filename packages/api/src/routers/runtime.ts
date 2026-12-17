import { runtimeRecentActivityQuerySchema, runtimeTurnListQuerySchema, runtimeTurnParamSchema } from "@neobuni/contracts";
import {
  getConversation,
  getRuntimeTurn,
  listRecentRuntimeSpans,
  listRecentRuntimeTurns,
  listRuntimeSpansByTurn,
  listRuntimeTurnsByConversation,
} from "@neobuni/db";
import { Effect } from "effect";

import { procedureWithInput, requireOwned, routesFor } from "./shared";

const runtimeRoute = routesFor(["Runtime"]);
const requireConversation = (profileId: string, conversationId: string) =>
  requireOwned(getConversation(conversationId), profileId, "conversation", conversationId, "Conversation not found");
const requireRuntimeTurn = (profileId: string, turnId: string) =>
  requireOwned(getRuntimeTurn(turnId), profileId, "runtime_turn", turnId, "Runtime turn not found");

export const runtimeRouter = {
  recentActivity: procedureWithInput(
    "runtime.recentActivity",
    runtimeRoute(
      "GET",
      "/runtime/recent-activity",
      "List recent runtime activity",
      "Return running turns, recently failed or aborted turns, and recent failed spans for the current profile."
    ),
    runtimeRecentActivityQuerySchema,
    (input, context) =>
      Effect.gen(function* () {
        const { profileId } = context;
        const { limit } = input;
        const [runningTurns, recentProblemTurns, recentFailedSpans] = yield* Effect.all(
          [
            listRecentRuntimeTurns(profileId, { statuses: ["running"], limit }),
            listRecentRuntimeTurns(profileId, { statuses: ["failed", "aborted"], limit }),
            listRecentRuntimeSpans({ profileId, statuses: ["failed"], limit }),
          ],
          { concurrency: "unbounded" }
        );
        return { runningTurns, recentProblemTurns, recentFailedSpans };
      })
  ),
  listTurns: procedureWithInput(
    "runtime.listTurns",
    runtimeRoute(
      "GET",
      "/conversations/{conversationId}/turns",
      "List conversation turns",
      "Return the runtime turns recorded for one conversation owned by the current profile."
    ),
    runtimeTurnListQuerySchema,
    (input, context) =>
      requireConversation(context.profileId, input.conversationId).pipe(Effect.andThen(listRuntimeTurnsByConversation(context.profileId, input.conversationId)))
  ),
  getTurn: procedureWithInput(
    "runtime.getTurn",
    runtimeRoute(
      "GET",
      "/runtime/turns/{turnId}",
      "Get a runtime turn",
      "Return one runtime turn owned by the current profile, or 404 when it does not exist."
    ),
    runtimeTurnParamSchema,
    (input, context) => requireRuntimeTurn(context.profileId, input.turnId)
  ),
  listTurnSpans: procedureWithInput(
    "runtime.listTurnSpans",
    runtimeRoute(
      "GET",
      "/runtime/turns/{turnId}/spans",
      "List runtime turn spans",
      "Return the ordered spans (model calls, tool calls, retrievals) recorded for one runtime turn."
    ),
    runtimeTurnParamSchema,
    (input, context) => requireRuntimeTurn(context.profileId, input.turnId).pipe(Effect.andThen(listRuntimeSpansByTurn(input.turnId)))
  ),
};
