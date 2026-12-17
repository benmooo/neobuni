import type { SurfacePolicy } from "@neobuni/contracts";
import { buildTurnContext, getRecentUserTexts } from "@neobuni/core";
import {
  getAgentConfig,
  getMemoryEmbeddingProviderConfig,
  getMemoryReasoningProviderConfig,
  getProfile,
  getProviderConfig,
  getSoulConfig,
  listCommitments,
  listGoals,
  listMessages,
  listRecentMemories,
  listRuntimeTurnsByConversation,
  listSchedules,
  listUnresolvedMemories,
  updateProfile,
} from "@neobuni/db";
import { Effect } from "effect";

import { toOpenAICompatibleConfig } from "../digest/memory-provider-config";
import { normalizeTimeZone } from "../tools/datetime-utils";
import { applyMemoryPolicy, getSurfacePolicy } from "./surface-policy";

const TURN_CONTEXT_LIMITS = {
  unresolvedMemoryCount: 4,
  recentMemoryWindowDays: 3,
  recentMemoryCount: 6,
  recentUserTextCount: 4,
  recentRuntimeTurnCount: 4,
} as const;

const toMemorySlice = (memory: {
  id: string;
  content: string;
  type: "event" | "thought" | "preference" | "fact" | "task";
  keywords: string[];
  unresolved: boolean;
  createdAt: string;
}) => ({
  id: memory.id,
  content: memory.content,
  type: memory.type,
  keywords: memory.keywords,
  unresolved: memory.unresolved,
  createdAt: memory.createdAt,
});

const loadGoalPromptContext = Effect.fnUntraced(function* (input: { profileId: string; surfacePolicy: SurfacePolicy }) {
  if (input.surfacePolicy.responseVisibility !== "private") {
    return { activeGoals: [], openCommitments: [] };
  }
  const [activeGoals, commitments] = yield* Effect.all([listGoals(input.profileId, "active"), listCommitments(input.profileId)], { concurrency: "unbounded" });
  return {
    activeGoals: activeGoals.slice(0, 5).map((goal) => ({
      id: goal.id,
      title: goal.title,
      desiredOutcome: goal.desiredOutcome,
      horizon: goal.horizon,
    })),
    openCommitments: commitments
      .filter((item) => item.status === "open" || item.status === "blocked")
      .slice(0, 12)
      .map((item) => ({
        goalId: item.goalId,
        title: item.title,
        status: item.status === "blocked" ? ("blocked" as const) : ("open" as const),
        dueAt: item.dueAt,
      })),
  };
});

const loadMemoryState = Effect.fnUntraced(function* (profileId: string, shouldLoadMemory: boolean) {
  if (!shouldLoadMemory) {
    return {
      unresolvedMemories: [],
      recentMemories: [],
      memoryEmbedding: null,
      memoryReasoning: null,
    };
  }
  const [unresolvedMemories, recentMemories, memoryEmbedding, memoryReasoning] = yield* Effect.all(
    [
      listUnresolvedMemories(profileId, TURN_CONTEXT_LIMITS.unresolvedMemoryCount),
      listRecentMemories(profileId, TURN_CONTEXT_LIMITS.recentMemoryWindowDays, TURN_CONTEXT_LIMITS.recentMemoryCount),
      getMemoryEmbeddingProviderConfig(profileId),
      getMemoryReasoningProviderConfig(profileId),
    ],
    { concurrency: "unbounded" }
  );
  return {
    unresolvedMemories,
    recentMemories,
    memoryEmbedding,
    memoryReasoning,
  };
});

const loadTurnContext = Effect.fn("loadTurnContext")(function* (input: {
  profileId: string;
  conversationId: string;
  latestUserText: string;
  clientTimezone: string | null;
  currentTurnId: string;
  surfacePolicy?: SurfacePolicy | null;
}) {
  const referenceNow = new Date().toISOString();
  const defaultTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const surfacePolicy = input.surfacePolicy ?? getSurfacePolicy("chat_private");
  const shouldLoadMemory = surfacePolicy.allowMemoryRecall || surfacePolicy.allowMemoryWrite;
  const [agentConfig, providerConfig, soulConfig, profile, schedules, persistedMessages, memory, runtimeTurns, goalContext] = yield* Effect.all(
    [
      getAgentConfig(input.profileId),
      getProviderConfig(input.profileId),
      getSoulConfig(input.profileId),
      getProfile(input.profileId),
      listSchedules(input.profileId),
      listMessages(input.conversationId),
      loadMemoryState(input.profileId, shouldLoadMemory),
      listRuntimeTurnsByConversation(input.profileId, input.conversationId),
      loadGoalPromptContext({ profileId: input.profileId, surfacePolicy }),
    ],
    { concurrency: "unbounded" }
  );
  const { memoryEmbedding, memoryReasoning } = memory;
  const persistedClientTimezone =
    input.clientTimezone !== null && normalizeTimeZone(input.clientTimezone) === input.clientTimezone ? input.clientTimezone : null;
  const hydratedProfile =
    profile && profile.timezone === null && persistedClientTimezone !== null
      ? ((yield* updateProfile(input.profileId, {
          timezone: persistedClientTimezone,
        })) ?? profile)
      : profile;
  const recentUserTexts = getRecentUserTexts(persistedMessages, TURN_CONTEXT_LIMITS.recentUserTextCount);
  const effectiveTimezone = persistedClientTimezone ?? hydratedProfile?.timezone ?? defaultTimezone;
  const previousRuntimeTurns = runtimeTurns.filter((turn) => turn.id !== input.currentTurnId).slice(0, TURN_CONTEXT_LIMITS.recentRuntimeTurnCount);
  const previousRuntimeTurn = previousRuntimeTurns[0] ?? null;
  const memorySlices = applyMemoryPolicy({
    policy: surfacePolicy,
    unresolvedSlices: memory.unresolvedMemories.map(toMemorySlice),
    recentSlices: memory.recentMemories.map(toMemorySlice),
  });
  const turnContext = buildTurnContext({
    turnInput: {
      profileId: input.profileId,
      conversationId: input.conversationId,
      latestUserText: input.latestUserText,
      timezone: persistedClientTimezone,
      now: referenceNow,
    },
    recentUserTexts,
    unresolvedSlices: memorySlices.unresolvedSlices,
    recentSlices: memorySlices.recentSlices,
    signalContext: {
      schedules: schedules.map((schedule) => ({
        id: schedule.id,
        type: schedule.type,
        title: schedule.title,
        triggerAt: schedule.triggerAt,
        timezone: schedule.timezone,
        status: schedule.status,
      })),
      recentRuntimeTurns: previousRuntimeTurns.map((turn) => ({
        id: turn.id,
        status: turn.status,
        protectiveLevel: turn.protectiveLevel,
        primaryStance: turn.primaryStance,
        memoryRecallStrategy: turn.memoryRecallStrategy,
        toolCallCount: turn.toolCallCount,
        startedAt: turn.startedAt,
      })),
      environment: { effectiveTimezone },
    },
    previousRuntimeState: previousRuntimeTurn
      ? {
          protectiveLevel: previousRuntimeTurn.protectiveLevel,
          primaryStance: previousRuntimeTurn.primaryStance,
          memoryRecallStrategy: previousRuntimeTurn.memoryRecallStrategy,
        }
      : null,
  });
  return {
    referenceNow,
    defaultTimezone,
    agentConfig,
    providerConfig,
    soulConfig,
    profile: hydratedProfile,
    schedules,
    persistedMessages,
    memoryEmbedding,
    memoryReasoning,
    goalContext,
    embeddingConfig: toOpenAICompatibleConfig(memoryEmbedding),
    reasoningConfig: toOpenAICompatibleConfig(memoryReasoning),
    effectiveTimezone,
    turnContext,
  };
});

export { loadGoalPromptContext, loadTurnContext, TURN_CONTEXT_LIMITS };
