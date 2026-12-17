import { describe, expect, it } from "@effect/vitest";
import { completeRuntimeTurn, createCommitment, createGoal, createRuntimeTurn, upsertProviderConfig } from "@neobuni/db";
import { seedTestConversation, seedTestMessage, seedTestProfile, testDatabaseLayer } from "@neobuni/db/testing/test-database";
import { Effect } from "effect";

import { loadTurnContext, TURN_CONTEXT_LIMITS } from "./load-turn-context";
import { getSurfacePolicy } from "./surface-policy";

const layer = testDatabaseLayer("runtime-load-turn-context");

const seedBase = Effect.gen(function* () {
  yield* seedTestProfile();
  yield* seedTestConversation({ id: "conversation-1" });
});

const configureMemory = (slot: "memory_embedding" | "memory_reasoning", model: string, apiKey: string) =>
  upsertProviderConfig("profile-1", slot, {
    provider: "openai",
    protocol: "openai",
    model,
    apiKey,
    baseUrl: "",
    enabled: true,
  });

const seedGoal = createGoal({
  id: "goal-1",
  profileId: "profile-1",
  title: "Ship",
  desiredOutcome: "Done",
  status: "active",
  horizon: "project",
  successCriteria: [],
  constraints: [],
  autonomyMode: "collaborate",
  planVersion: 1,
  nextReviewAt: null,
});

describe("loadTurnContext", () => {
  it.effect("exposes named limits for turn context loading", () =>
    Effect.sync(() => {
      expect(TURN_CONTEXT_LIMITS).toEqual({
        unresolvedMemoryCount: 4,
        recentMemoryWindowDays: 3,
        recentMemoryCount: 6,
        recentUserTextCount: 4,
        recentRuntimeTurnCount: 4,
      });
    })
  );

  it.effect("loads memory configs and recent runtime turns for private chat", () =>
    Effect.gen(function* () {
      yield* seedBase;
      yield* seedTestMessage({ content: "first" });
      yield* configureMemory("memory_embedding", "text-embedding-3-small", "embedding-key");
      yield* configureMemory("memory_reasoning", "gpt-4.1-mini", "reasoning-key");
      const turns = yield* Effect.forEach(Array.from({ length: 6 }), () =>
        createRuntimeTurn({
          profileId: "profile-1",
          conversationId: "conversation-1",
          providerKey: "openai",
          modelKey: "gpt-4.1-mini",
        })
      );
      const currentTurnId = turns[0]?.id ?? "";
      for (const turn of turns.slice(1)) {
        yield* completeRuntimeTurn(turn.id, {
          protectiveLevel: 1,
          primaryStance: "neutral",
          memoryRecallStrategy: "pre_recall",
          toolCallCount: 1,
        });
      }
      const result = yield* loadTurnContext({
        profileId: "profile-1",
        conversationId: "conversation-1",
        latestUserText: "hello",
        clientTimezone: null,
        currentTurnId,
        surfacePolicy: getSurfacePolicy("chat_private"),
      });
      const recentTurns = result.turnContext.signalContext.recentRuntimeTurns;
      expect(recentTurns).toHaveLength(TURN_CONTEXT_LIMITS.recentRuntimeTurnCount);
      expect(recentTurns.some((turn) => turn.id === currentTurnId)).toBe(false);
      expect(result.embeddingConfig).toEqual({
        apiKey: "embedding-key",
        model: "text-embedding-3-small",
        baseUrl: undefined,
        dimensions: undefined,
      });
      expect(result.reasoningConfig).toEqual({
        apiKey: "reasoning-key",
        model: "gpt-4.1-mini",
        baseUrl: undefined,
        dimensions: undefined,
      });
      expect(result.effectiveTimezone).toBe("Asia/Shanghai");
    }).pipe(Effect.provide(layer))
  );

  it.effect("loads goal context even when private memory recall is disabled", () =>
    Effect.gen(function* () {
      yield* seedBase;
      yield* seedGoal;
      yield* createCommitment({
        profileId: "profile-1",
        goalId: "goal-1",
        kind: "task",
        status: "open",
        owner: "user",
        title: "Review",
        dueAt: null,
        evidenceIds: [],
      });
      const result = yield* loadTurnContext({
        profileId: "profile-1",
        conversationId: "conversation-1",
        latestUserText: "hello",
        clientTimezone: null,
        currentTurnId: "turn-1",
        surfacePolicy: {
          ...getSurfacePolicy("chat_private"),
          allowMemoryRecall: false,
        },
      });
      expect(result.goalContext).toEqual({
        activeGoals: [
          {
            id: "goal-1",
            title: "Ship",
            desiredOutcome: "Done",
            horizon: "project",
          },
        ],
        openCommitments: [{ goalId: "goal-1", title: "Review", status: "open", dueAt: null }],
      });
    }).pipe(Effect.provide(layer))
  );

  it.effect("skips memory configs and goal context for public-safe surfaces", () =>
    Effect.gen(function* () {
      yield* seedBase;
      yield* configureMemory("memory_embedding", "text-embedding-3-small", "embedding-key");
      yield* seedGoal;
      const result = yield* loadTurnContext({
        profileId: "profile-1",
        conversationId: "conversation-1",
        latestUserText: "hello",
        clientTimezone: null,
        currentTurnId: "turn-1",
        surfacePolicy: getSurfacePolicy("chat_public_safe"),
      });
      expect(result.embeddingConfig).toBeNull();
      expect(result.reasoningConfig).toBeNull();
      expect(result.goalContext).toEqual({
        activeGoals: [],
        openCommitments: [],
      });
    }).pipe(Effect.provide(layer))
  );
});
