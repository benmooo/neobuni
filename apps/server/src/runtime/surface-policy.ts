import type { RuntimeSurface, SurfacePolicy } from "@neobuni/contracts";

import { scheduleMutationToolNameSet } from "../tools/execution-tool-names";

const publicSafeResearchAndDeliveryToolAllowlist =
  "get_news_brief get_news_headlines list_channel_targets list_news_briefs list_news_sources now fetch_page extract_page resolve_news_source search_news_sources search_web send_channel_message summarize_page".split(
    " "
  );
const publicSafeChatToolAllowlist =
  `create_schedule create_reminder delete_schedule ${publicSafeResearchAndDeliveryToolAllowlist.join(" ")} get_schedule list_schedules update_schedule`.split(
    " "
  );

const publicPolicy = (surface: RuntimeSurface, toolAllowlist: readonly string[], allowScheduleMutation: boolean): SurfacePolicy => ({
  surface,
  allowMemoryRecall: false,
  allowMemoryWrite: false,
  allowAutobiographicalContext: false,
  allowScheduleMutation,
  toolAllowlist: [...toolAllowlist],
  responseVisibility: "group",
});

const getSurfacePolicy = (surface: RuntimeSurface): SurfacePolicy =>
  surface === "chat_public_safe"
    ? publicPolicy(surface, publicSafeChatToolAllowlist, true)
    : surface === "task_run_public_safe"
      ? publicPolicy(surface, publicSafeResearchAndDeliveryToolAllowlist, false)
      : {
          surface,
          allowMemoryRecall: true,
          allowMemoryWrite: true,
          allowAutobiographicalContext: true,
          allowScheduleMutation: true,
          toolAllowlist: null,
          responseVisibility: "private",
        };

const filterToolNamesForSurfacePolicy = (toolNames: readonly string[], policy: SurfacePolicy) =>
  toolNames.filter((toolName) => policy.allowScheduleMutation || !scheduleMutationToolNameSet.has(toolName));

const applyMemoryPolicy = <T>(input: { policy: SurfacePolicy; unresolvedSlices: T[]; recentSlices: T[] }) =>
  input.policy.allowMemoryRecall
    ? {
        unresolvedSlices: [...input.unresolvedSlices],
        recentSlices: [...input.recentSlices],
      }
    : { unresolvedSlices: [] as T[], recentSlices: [] as T[] };

export { applyMemoryPolicy, filterToolNamesForSurfacePolicy, getSurfacePolicy };
