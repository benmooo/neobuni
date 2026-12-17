import { nowDef } from "@neobuni/contracts";
import { Effect } from "effect";

import { appendToolEvent, defineTool } from "./execute-tool";
import { getNowSnapshot } from "./time-context";
import type { ServerToolContext } from "./types";

const createNowTool = (context: ServerToolContext) =>
  defineTool(
    context,
    nowDef,
    Effect.fnUntraced(function* () {
      const snapshot = getNowSnapshot(context);
      yield* appendToolEvent(context, "tool.now", { timezone: snapshot.timezone });
      return snapshot;
    })
  );

export { createNowTool };
