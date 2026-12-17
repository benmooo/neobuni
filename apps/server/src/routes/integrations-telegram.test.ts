import { expect, layer } from "@effect/vitest";
import type { EffectRuntime } from "@neobuni/api/context";
import type { StudyGoalConfig } from "@neobuni/contracts";
import {
  appendEvent,
  createConversation,
  createExternalConversationBinding,
  createGoal,
  createStudyPlan,
  createStudySessions,
  type Database,
  getExternalConversationBinding,
  getStudyGoalConfig,
  getStudySession,
  listConversations,
  listEvents,
  upsertMessagingPlatformConfig,
  upsertStudyGoalConfig,
} from "@neobuni/db";
import { resetTables, seedTestProfile, testDatabaseLayer } from "@neobuni/db/testing/test-database";
import { type Context, Effect, Layer } from "effect";
import { Hono } from "hono";

import { EffectRunner } from "../effect/runner";
import { TelegramService } from "../integrations/telegram";
import { WebSearchService } from "../integrations/web/provider";
import { ProviderService } from "../providers/ProviderService";
import { createTelegramIntegrationRoutes } from "./integrations-telegram";

const calls = {
  answer: [] as Array<{ input: unknown; profileId: string }>,
  edit: [] as Array<{ input: unknown; profileId: string }>,
  send: [] as Array<{ input: unknown; profileId: string }>,
};

let activeRuntime: EffectRuntime | null = null;

const forwardedRuntime: EffectRuntime = {
  runPromise: <A, E, R>(effect: Effect.Effect<A, E, R>) => {
    if (!activeRuntime) {
      throw new Error("test runtime is not ready");
    }
    return activeRuntime.runPromise(effect);
  },
};

const testLayer = Layer.mergeAll(
  testDatabaseLayer("telegram-integration-routes"),
  ProviderService.layerTest({}),
  Layer.succeed(
    WebSearchService,
    WebSearchService.of({
      fetchPage: () => Effect.die("unused"),
      requireProvider: () => Effect.die("unused"),
      resolveProvider: () => Effect.succeed(null),
      search: () => Effect.die("unused"),
    })
  ),
  Layer.succeed(
    TelegramService,
    TelegramService.of({
      answerCallbackQuery: (profileId, input) =>
        Effect.sync(() => {
          calls.answer.push({ input, profileId });
        }),
      editMessageText: (profileId, input) =>
        Effect.sync(() => {
          calls.edit.push({ input, profileId });
        }),
      getEffectiveConfig: () => Effect.die("unused"),
      listTargets: () => Effect.succeed([]),
      saveConfig: () => Effect.die("unused"),
      sendMessage: (profileId, input) =>
        Effect.sync(() => {
          calls.send.push({ input, profileId });
          return {
            delivered: true,
            messageId: "987",
            preview: input.message.type === "text" ? input.message.text : "",
            target: {
              platform: "telegram" as const,
              targetAlias: null,
              targetId: input.targetId ?? "",
            },
          };
        }),
    })
  ),
  Layer.succeed(EffectRunner, EffectRunner.of(forwardedRuntime))
);

type TestServices = Database | ProviderService | WebSearchService | TelegramService | EffectRunner;

const makeRuntime = (context: Context.Context<TestServices>): EffectRuntime => ({
  runPromise: <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.runPromise(Effect.provide(effect, context as unknown as Context.Context<R>) as Effect.Effect<A, E, never>),
});

const request = (runtime: EffectRuntime, body: unknown, secret = "telegram-secret") => {
  const app = new Hono().route("/v1/integrations/telegram", createTelegramIntegrationRoutes({ runtime }));
  return Effect.promise(async () => {
    const response = await app.request("/v1/integrations/telegram/events", {
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers: {
        "content-type": "application/json",
        "x-telegram-bot-api-secret-token": secret,
      },
      method: "POST",
    });
    return {
      json: (await response.json()) as unknown,
      status: response.status,
    };
  });
};

const resetState = Effect.gen(function* () {
  yield* resetTables(
    "study_mastery",
    "study_checks",
    "study_sessions",
    "study_plan_nodes",
    "study_plans",
    "study_goal_configs",
    "goals",
    "events",
    "runtime_spans",
    "runtime_turns",
    "messages",
    "conversations",
    "external_conversation_bindings",
    "external_event_receipts",
    "messaging_targets",
    "messaging_integrations",
    "profiles",
    "`user`"
  );
  calls.answer.length = 0;
  calls.edit.length = 0;
  calls.send.length = 0;
});

const prepare = Effect.gen(function* () {
  yield* resetState;
  yield* seedTestProfile({ email: "telegram-routes@example.com" });
  yield* upsertMessagingPlatformConfig("profile-1", "telegram", {
    appId: "",
    botToken: "telegram_bot_token_123",
    enabled: true,
    metadata: { botUsername: "buni_bot" },
    publicKey: "",
    targets: [],
    webhookSecret: "telegram-secret",
  });
});

const goalConfig: StudyGoalConfig = {
  channels: [],
  dailyMinutes: 90,
  planStyle: {
    maxLessonMinutes: 45,
    minLessonMinutes: 20,
    reviewRatio: 0.35,
  },
  quietHours: null,
  restDays: [0],
  studyWindow: { end: "22:30", start: "20:00" },
  syllabusTemplateId: "system-architect-2026",
  targetAt: "2027-05-23T00:00:00.000Z",
  timezone: "Asia/Shanghai",
};

const seedStudyFor = (goalId: string) =>
  Effect.gen(function* () {
    yield* prepare;
    yield* createGoal({
      autonomyMode: "collaborate",
      constraints: [],
      desiredOutcome: "Pass",
      horizon: "project",
      id: goalId,
      nextReviewAt: null,
      planVersion: 0,
      profileId: "profile-1",
      status: "active",
      successCriteria: [],
      title: "Pass the exam",
    });
    yield* upsertStudyGoalConfig({
      config: goalConfig,
      goalId,
      profileId: "profile-1",
    });
    yield* createStudyPlan({
      nodes: [
        {
          checkSpecs: [],
          estimatedMinutes: 40,
          howText: "Draw a scenario",
          id: "lesson-1",
          kind: "lesson",
          objective: "Quality attributes",
          order: 1,
          paper: "case",
          parentId: "topic-1",
          planId: "plan-1",
          prerequisites: [],
          resources: [],
          syllabusRefs: ["topic.quality"],
          title: "Quality attributes",
          weight: 1,
          whatText: "Quality attributes and trade-offs",
        },
      ],
      plan: {
        diagnostics: [],
        goalId,
        id: "plan-1",
        profileId: "profile-1",
        status: "active",
        templateId: "system-architect-2026",
        version: 1,
      },
    });
    yield* createStudySessions([
      {
        actualMinutes: null,
        completedAt: null,
        durationMinutes: 40,
        goalId,
        id: "session-1",
        notes: null,
        planNodeId: "lesson-1",
        profileId: "profile-1",
        rescheduledFrom: null,
        scheduledFor: "2026-12-17T20:30",
        startedAt: null,
        status: "planned",
        timezone: "Asia/Shanghai",
      },
    ]);
  });

const seedStudy = seedStudyFor("goal-1");

const seedScoutDigest = Effect.gen(function* () {
  yield* prepare;
  yield* appendEvent("profile-1", "study.scout_sent", {
    digestId: "ab12cd34",
    goalId: "goal-1",
    items: [
      {
        host: "zhihu.com",
        kind: "article",
        title: "质量属性场景实战",
        topicKey: "node-1",
        url: "https://zhihu.com/p/1",
      },
      {
        host: "ruankao.org.cn",
        kind: "past-exam",
        topicKey: "node-1",
        url: "https://ruankao.org.cn/p/2",
      },
      {
        host: "example.com",
        kind: "article",
        topicKey: "node-1",
        url: "https://example.com/p/3",
      },
    ],
    localDate: "2026-05-20",
  });
});

const bindRuntime = Effect.gen(function* () {
  const context = yield* Effect.context<TestServices>();
  const runtime = makeRuntime(context);
  activeRuntime = runtime;
  return runtime;
});

layer(testLayer)("telegram integration routes", (it) => {
  it.effect("creates a hidden conversation binding and replies to a /buni command", () =>
    Effect.gen(function* () {
      yield* prepare;
      const runtime = yield* bindRuntime;
      const body = {
        message: {
          chat: {
            id: -1_001_234_567_890,
            title: "Friends Room",
            type: "supergroup",
          },
          message_id: 2001,
          text: "/buni 整理今天 AI 热点",
        },
        update_id: 1001,
      };

      const first = yield* request(runtime, body);
      expect(first.status).toBe(200);
      expect(first.json).toEqual({ ok: true });

      const binding = yield* getExternalConversationBinding({
        platform: "telegram",
        profileId: "profile-1",
        scopeKey: "-1001234567890",
        scopeType: "telegram_chat",
      });
      expect(binding?.conversationId).toBeTruthy();
      const conversations = yield* listConversations("profile-1", {
        includeHidden: true,
      });
      expect(conversations).toHaveLength(1);
      expect(conversations[0]).toMatchObject({
        hidden: true,
        id: binding?.conversationId,
        modelKey: "default",
        title: "[telegram] -1001234567890",
      });
      expect(calls.send).toHaveLength(1);
      expect(calls.send[0]?.profileId).toBe("profile-1");
      expect(calls.send[0]?.input).toMatchObject({
        message: {
          text: expect.stringContaining("整理今天 AI 热点"),
          type: "text",
        },
        replyToMessageId: 2001,
        targetId: "-1001234567890",
      });

      const duplicate = yield* request(runtime, body);
      expect(duplicate.json).toEqual({ duplicate: true, ok: true });
      expect(calls.send).toHaveLength(1);
    })
  );

  it.effect("reuses an existing binding for reply-to-bot messages", () =>
    Effect.gen(function* () {
      yield* prepare;
      const conversation = yield* createConversation("profile-1", {
        hidden: true,
        modelKey: "default",
        title: "[telegram] -1001234567890",
      });
      yield* createExternalConversationBinding({
        conversationId: conversation.id,
        platform: "telegram",
        profileId: "profile-1",
        scopeKey: "-1001234567890",
        scopeType: "telegram_chat",
      });
      const runtime = yield* bindRuntime;

      const response = yield* request(runtime, {
        message: {
          chat: {
            id: -1_001_234_567_890,
            title: "Friends Room",
            type: "supergroup",
          },
          message_id: 2002,
          reply_to_message: {
            from: { is_bot: true, username: "buni_bot" },
            message_id: 2000,
          },
          text: "继续展开第二条",
        },
        update_id: 1002,
      });

      expect(response.status).toBe(200);
      expect(response.json).toEqual({ ok: true });
      const conversations = yield* listConversations("profile-1", {
        includeHidden: true,
      });
      expect(conversations).toHaveLength(1);
      expect(conversations[0]?.id).toBe(conversation.id);
      expect(calls.send).toHaveLength(1);
      expect(calls.send[0]?.input).toMatchObject({
        message: {
          text: expect.stringContaining("继续展开第二条"),
          type: "text",
        },
        replyToMessageId: 2002,
        targetId: "-1001234567890",
      });
    })
  );

  it.effect("ignores non-command group messages that are not replies to the bot", () =>
    Effect.gen(function* () {
      yield* prepare;
      const runtime = yield* bindRuntime;

      const response = yield* request(runtime, {
        message: {
          chat: {
            id: -1_001_234_567_890,
            title: "Friends Room",
            type: "supergroup",
          },
          message_id: 2003,
          text: "hello everyone",
        },
        update_id: 1003,
      });

      expect(response.status).toBe(200);
      expect(response.json).toEqual({ ignored: true, ok: true });
      expect(calls.send).toHaveLength(0);
      expect(yield* listConversations("profile-1", { includeHidden: true })).toHaveLength(0);
    })
  );

  it.effect("rejects requests with an invalid Telegram secret token", () =>
    Effect.gen(function* () {
      yield* prepare;
      const runtime = yield* bindRuntime;

      const response = yield* request(
        runtime,
        {
          message: {
            chat: { id: -1_001_234_567_890, type: "supergroup" },
            message_id: 2004,
            text: "/buni test",
          },
          update_id: 1004,
        },
        "wrong-secret"
      );

      expect(response.status).toBe(404);
    })
  );

  it.effect("rejects invalid JSON bodies", () =>
    Effect.gen(function* () {
      yield* prepare;
      const runtime = yield* bindRuntime;

      const response = yield* request(runtime, "{not json");

      expect(response.status).toBe(400);
      expect(response.json).toEqual({ error: "Invalid JSON body" });
    })
  );

  it.effect("applies a nudge button and rewrites the message", () =>
    Effect.gen(function* () {
      yield* seedStudy;
      const runtime = yield* bindRuntime;

      const response = yield* request(runtime, {
        callback_query: {
          data: "st:tomorrow:session-1",
          from: { id: 42 },
          id: "callback-1",
          message: {
            chat: { id: 42, type: "private" },
            message_id: 777,
            text: "20:30 · Quality attributes",
          },
        },
        update_id: 2001,
      });

      expect(response.status).toBe(200);
      expect(response.json).toEqual({ acted: true, ok: true });
      const session = yield* getStudySession("session-1");
      expect(session?.scheduledFor.endsWith("T20:30")).toBe(true);
      expect(session?.status).toBe("planned");
      expect(calls.answer).toHaveLength(1);
      expect(calls.answer[0]).toEqual({
        input: { callbackQueryId: "callback-1", text: "已改到明晚" },
        profileId: "profile-1",
      });
      expect(calls.edit).toHaveLength(1);
      expect(calls.edit[0]?.profileId).toBe("profile-1");
      expect(calls.edit[0]?.input).toMatchObject({
        messageId: "777",
        targetId: "42",
        text: expect.stringContaining("已改到明晚"),
      });
      expect(calls.send).toHaveLength(0);
    })
  );

  it.effect("routes a scout save button to the scout actions", () =>
    Effect.gen(function* () {
      yield* seedScoutDigest;
      const runtime = yield* bindRuntime;

      const response = yield* request(runtime, {
        callback_query: {
          data: "sc:save:1:ab12cd34",
          from: { id: 42 },
          id: "callback-2",
          message: {
            chat: { id: 42, type: "private" },
            message_id: 778,
            text: "📚 今日精选材料 · 2 条",
          },
        },
        update_id: 3001,
      });

      expect(response.status).toBe(200);
      expect(response.json).toEqual({ acted: true, ok: true });
      expect(calls.answer).toEqual([
        {
          input: {
            callbackQueryId: "callback-2",
            text: "还没有配置搜索服务的密钥，暂时存不了。",
          },
          profileId: "profile-1",
        },
      ]);
      expect(calls.edit).toEqual([
        {
          input: {
            messageId: "778",
            targetId: "42",
            text: "收藏失败：缺少搜索服务密钥。",
          },
          profileId: "profile-1",
        },
      ]);
    })
  );

  for (const [data, action] of [
    ["sc:quiz:0:ab12cd34", "quiz"],
    ["sc:skip:2:ab12cd34", "skip"],
    ["sc:later:0:ab12cd34", "later"],
  ] as const) {
    it.effect(`routes ${data} to the scout actions`, () =>
      Effect.gen(function* () {
        yield* seedScoutDigest;
        const runtime = yield* bindRuntime;

        const response = yield* request(runtime, {
          callback_query: {
            data,
            from: { id: 42 },
            id: "callback-3",
            message: {
              chat: { id: 42, type: "private" },
              message_id: 779,
            },
          },
          update_id: 3002,
        });

        expect(response.status).toBe(200);
        expect(response.json).toEqual({ acted: true, ok: true });
        expect(calls.edit).toHaveLength(1);
        expect(calls.edit[0]?.input).toMatchObject({
          messageId: "779",
          targetId: "42",
        });
        if (action !== "quiz") {
          const events = yield* listEvents("profile-1");
          const feedback = events.find((event) => event.type === "study.scout_feedback");
          expect(feedback?.payload).toMatchObject({
            action,
            digestId: "ab12cd34",
          });
        }
      })
    );
  }

  it.effect("ignores malformed scout buttons", () =>
    Effect.gen(function* () {
      yield* prepare;
      const runtime = yield* bindRuntime;

      const response = yield* request(runtime, {
        callback_query: {
          data: "sc:save:0:",
          from: { id: 42 },
          id: "callback-4",
          message: { chat: { id: 42, type: "private" }, message_id: 780 },
        },
        update_id: 3003,
      });

      expect(response.status).toBe(200);
      expect(response.json).toEqual({ ignored: true, ok: true });
      expect(calls.answer).toHaveLength(0);
      expect(calls.edit).toHaveLength(0);
    })
  );

  it.effect("binds the chat when the start payload carries a study goal", () =>
    Effect.gen(function* () {
      yield* seedStudyFor("goal-123456");
      const runtime = yield* bindRuntime;

      const response = yield* request(runtime, {
        message: {
          chat: { id: 42, type: "private" },
          message_id: 2002,
          text: "/start bunistudy_goal-123456",
        },
        update_id: 2002,
      });

      expect(response.status).toBe(200);
      expect(response.json).toEqual({ bound: true, ok: true });
      const config = yield* getStudyGoalConfig("goal-123456");
      expect(config?.channels).toEqual([
        {
          platform: "telegram",
          targetAlias: "study-123456",
          targetId: "42",
        },
      ]);
      expect(calls.send).toHaveLength(1);
      expect(calls.send[0]?.profileId).toBe("profile-1");
      expect(calls.send[0]?.input).toMatchObject({
        message: {
          text: expect.stringContaining("已绑定"),
          type: "text",
        },
        targetId: "42",
      });
      expect(yield* listConversations("profile-1", { includeHidden: true })).toHaveLength(0);
    })
  );
});
