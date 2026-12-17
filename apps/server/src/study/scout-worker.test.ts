import { describe, expect, it } from "@effect/vitest";
import type { StudyGoalConfig, StudyPlanNode, StudyScoutRunResult, StudySession } from "@neobuni/contracts";
import {
  createGoal,
  createStudyPlan,
  createStudySessions,
  Database,
  listEvents,
  upsertProviderConfig,
  upsertStudyGoalConfig,
  upsertStudyMastery,
} from "@neobuni/db";
import { seedTestProfile, testDatabaseLayer } from "@neobuni/db/testing/test-database";
import { Effect, Layer } from "effect";
import { AppConfig, buildAppConfig, type StudyScoutConfig } from "../config";
import { ENV } from "../env.server";
import { DiscordService } from "../integrations/discord";
import { FeishuService } from "../integrations/feishu";
import { QqService } from "../integrations/qq";
import { TelegramService } from "../integrations/telegram";
import { WebSearchService } from "../integrations/web/provider";
import { ProviderService } from "../providers/ProviderService";
import type { ScoutPick } from "./scout-service";
import { digestText, isWithinScoutWindow, StudyScoutWorker } from "./scout-worker";

const baseWorkers = buildAppConfig(ENV, {}).workers;
const studyConfig: StudyGoalConfig = {
  channels: [{ platform: "telegram", targetAlias: "me", targetId: null }],
  dailyMinutes: 90,
  planStyle: { maxLessonMinutes: 45, minLessonMinutes: 20, reviewRatio: 0.35 },
  quietHours: null,
  restDays: [0],
  studyWindow: { end: "22:30", start: "20:00" },
  syllabusTemplateId: "system-architect-2026",
  targetAt: "2027-05-23T00:00:00.000Z",
  timezone: "Asia/Shanghai",
};
const config: StudyScoutConfig = { enabled: true, minRerankScore: 1.5, perDay: 2, tickMs: 60_000 };
const node: StudyPlanNode = {
  checkSpecs: [],
  estimatedMinutes: 40,
  howText: null,
  id: "lesson-1",
  kind: "lesson",
  objective: "理解质量属性",
  order: 0,
  paper: "case",
  parentId: "module-1",
  planId: "plan-1",
  prerequisites: [],
  resources: [],
  syllabusRefs: ["KP-3.2"],
  title: "质量属性战术",
  weight: 1,
  whatText: null,
};
const session: StudySession = {
  actualMinutes: null,
  completedAt: null,
  createdAt: "2026-10-01T00:00:00.000Z",
  durationMinutes: 40,
  goalId: "goal-1",
  id: "session-1",
  notes: null,
  planNodeId: "lesson-1",
  profileId: "profile-1",
  rescheduledFrom: null,
  scheduledFor: "2026-10-26T20:30",
  startedAt: null,
  status: "planned",
  timezone: "Asia/Shanghai",
  updatedAt: "2026-10-01T00:00:00.000Z",
};
const pick: ScoutPick = {
  authority: 3,
  confidence: 0.82,
  host: "example.com",
  kind: "article",
  publishedAt: "2026-09-01",
  rerankScore: 2.4,
  snippet: null,
  summary: "质量属性战术的落地经验。",
  title: "质量属性战术实践",
  topicKey: "lesson-1",
  topicLabel: "质量属性战术",
  url: "https://example.com/post",
  why: "对应你正在学的质量属性战术",
};
const searchItem = {
  authority: 3,
  publishedAt: "2026-09-01",
  rank: 1,
  rerankScore: 2.4,
  snippet: null,
  sourceName: null,
  summary: "摘要",
  title: "质量属性战术实践",
  url: "https://example.com/post",
};
const defaultProvider = { apiKey: "sk_test", baseUrl: "https://api.deepseek.com", kind: "deepseek" as const };
interface Call {
  input: unknown;
  profileId: string;
}
const noop = {
  answerCallbackQuery: () => Effect.void,
  editMessageText: () => Effect.void,
  getEffectiveConfig: () => Effect.die(new Error("unused")),
  getTenantAccessToken: () => Effect.die(new Error("unused")),
  listTargets: () => Effect.succeed([]),
  saveConfig: () => Effect.die(new Error("unused")),
  verifyInteractionSignature: () => false,
};
const record = (calls: Call[]) => (profileId: string, input: unknown) =>
  Effect.sync(() => {
    calls.push({ profileId, input });
    return { delivered: true, messageId: "1" };
  });
const searchRecorder =
  (queries: string[], items = [searchItem]) =>
  (query: string) =>
    Effect.sync(() => {
      queries.push(query);
      return { items, provider: "deepseek", query };
    });
const makeLayer = (
  input: {
    otherCalls?: Call[];
    provider?: typeof defaultProvider | null;
    providerResponse?: string;
    scoutConfig?: Partial<StudyScoutConfig>;
    search?: (query: string) => Effect.Effect<unknown, unknown>;
    telegramCalls?: Call[];
  } = {}
) => {
  const telegramCalls = input.telegramCalls ?? [];
  const otherCalls = input.otherCalls ?? [];
  const search = input.search ?? searchRecorder([]);
  const providerLayer = Layer.succeed(
    ProviderService,
    ProviderService.of({
      createChatCompletion: () =>
        Effect.succeed(input.providerResponse ?? JSON.stringify({ picks: [{ confidence: 0.82, index: 0, why: "对应你正在学的质量属性战术" }] })),
      createEmbedding: () => Effect.die(new Error("unused")),
      createTextAdapter: () => Effect.die(new Error("unused")),
      listOpenCodeModels: () => Effect.succeed([]),
    } as never)
  );
  const webLayer = Layer.succeed(
    WebSearchService,
    WebSearchService.of({
      fetchPage: () => Effect.die(new Error("unused")),
      requireProvider: () => Effect.succeed(null),
      resolveProvider: () => Effect.succeed(input.provider === undefined ? defaultProvider : input.provider),
      search: (request: { query: string }) => search(request.query),
    } as never)
  );
  return StudyScoutWorker.layer.pipe(
    Layer.provide(
      AppConfig.layerTest({
        workers: { ...baseWorkers, studyScout: { ...baseWorkers.studyScout, ...input.scoutConfig } },
      })
    ),
    Layer.provide(providerLayer),
    Layer.provide(webLayer),
    Layer.provide(Layer.succeed(TelegramService, TelegramService.of({ ...noop, sendMessage: record(telegramCalls) } as never))),
    Layer.provide(Layer.succeed(DiscordService, DiscordService.of({ ...noop, sendMessage: record(otherCalls) } as never))),
    Layer.provide(Layer.succeed(FeishuService, FeishuService.of({ ...noop, sendMessage: record(otherCalls) } as never))),
    Layer.provide(Layer.succeed(QqService, QqService.of({ ...noop, sendMessage: record(otherCalls) } as never))),
    Layer.provideMerge(testDatabaseLayer("study-scout-worker"))
  );
};
const seedEvent = (input: { createdAt: string; payload: Record<string, unknown>; type: string }) =>
  Effect.gen(function* () {
    const { client } = yield* Database;
    yield* Effect.promise(() =>
      client.execute({
        sql: "INSERT INTO events (id, profile_id, type, payload_json, created_at) VALUES (?, ?, ?, ?, ?)",
        args: [crypto.randomUUID(), "profile-1", input.type, JSON.stringify(input.payload), input.createdAt],
      })
    );
  });
const seedScout = (input?: {
  events?: Array<{ createdAt: string; payload: Record<string, unknown>; type: string }>;
  mastery?: Array<{ planNodeId: string; score: number }>;
  nodes?: StudyPlanNode[];
  sessions?: StudySession[];
  studyConfig?: StudyGoalConfig;
}) =>
  Effect.gen(function* () {
    yield* seedTestProfile({ email: "study-scout@example.com" });
    const goal = yield* createGoal({
      id: "goal-1",
      profileId: "profile-1",
      title: "Pass the exam",
      desiredOutcome: "Pass",
      status: "active",
      horizon: "project",
      successCriteria: [],
      constraints: [],
      autonomyMode: "collaborate",
      planVersion: 0,
      nextReviewAt: null,
    });
    yield* upsertStudyGoalConfig({ goalId: goal.id, profileId: "profile-1", config: input?.studyConfig ?? studyConfig });
    yield* upsertProviderConfig("profile-1", "memory_reasoning", {
      provider: "deepseek",
      model: "deepseek-chat",
      apiKey: "sk_test",
      baseUrl: "https://api.deepseek.com",
      enabled: true,
    });
    yield* createStudyPlan({
      plan: {
        id: "plan-1",
        profileId: "profile-1",
        goalId: goal.id,
        version: 1,
        status: "active",
        templateId: "system-architect-2026",
        diagnostics: [],
        activatedAt: "2026-10-25T00:00:00.000Z",
      },
      nodes: input?.nodes ?? [node],
    });
    yield* createStudySessions((input?.sessions ?? [session]).map((item) => ({ ...item, profileId: "profile-1", goalId: goal.id })));
    for (const row of input?.mastery ?? []) {
      yield* upsertStudyMastery({
        attempts: 1,
        confidence: 1,
        goalId: goal.id,
        lastAssessedAt: "2026-10-01T00:00:00.000Z",
        lastScore: row.score,
        nextReviewAt: null,
        planNodeId: row.planNodeId,
        score: row.score,
      });
    }
    for (const event of input?.events ?? []) {
      yield* seedEvent(event);
    }
  });
const now = new Date("2026-10-26T11:45:00.000Z");
const sweep = (layerInput: Parameters<typeof makeLayer>[0], seedInput?: Parameters<typeof seedScout>[0], nowDate = now) =>
  Effect.gen(function* () {
    yield* seedScout(seedInput);
    const worker = yield* StudyScoutWorker;
    const result = yield* worker.runSweep({ config, now: nowDate });
    return { events: yield* listEvents("profile-1"), result };
  }).pipe(Effect.provide(makeLayer(layerInput)));

describe("scout helpers", () => {
  it("keeps the pre-window slot half-open", () => {
    expect(isWithinScoutWindow({ config: studyConfig, localClock: "19:29" })).toBe(false);
    expect(isWithinScoutWindow({ config: studyConfig, localClock: "19:30" })).toBe(true);
    expect(isWithinScoutWindow({ config: studyConfig, localClock: "19:59" })).toBe(true);
    expect(isWithinScoutWindow({ config: studyConfig, localClock: "20:00" })).toBe(false);
  });
  it("lists each digest pick with host, date, kind and reason", () => {
    const text = digestText({ localDate: "2026-10-26", picks: [pick] });
    expect(text).toContain("📚 今日精选材料 · 1 条");
    expect(text).toContain("1. 质量属性战术实践");
    expect(text).toContain("example.com · 2026-09-01 · 文章");
    expect(text).toContain("为什么值得看：对应你正在学的质量属性战术");
  });
});

describe("StudyScoutWorker", () => {
  it.effect("delivers a digest with actionable buttons inside the window", () =>
    Effect.gen(function* () {
      const telegramCalls: Call[] = [];
      const { result } = yield* sweep({ telegramCalls });
      expect(result).toMatchObject({ delivered: 1, digestCount: 1, failed: 0 });
      expect(telegramCalls).toHaveLength(1);
      const sent = telegramCalls[0]?.input as {
        message: { text: string };
        replyMarkup: { inline_keyboard: Array<Array<{ callback_data: string }>> };
      };
      expect(sent.message.text).toContain("今日精选材料");
      const buttons = sent.replyMarkup.inline_keyboard.flat();
      expect(buttons.map((button) => button.callback_data)).toEqual([
        expect.stringMatching(/^sc:save:0:[0-9a-f]+$/),
        expect.stringMatching(/^sc:quiz:0:[0-9a-f]+$/),
        expect.stringMatching(/^sc:skip:0:[0-9a-f]+$/),
        expect.stringMatching(/^sc:later:0:[0-9a-f]+$/),
      ]);
      expect(buttons.every((button) => button.callback_data.length <= 64)).toBe(true);
    })
  );

  it.effect("records the sent digest event", () =>
    Effect.gen(function* () {
      const { events } = yield* sweep({});
      expect(events.find((event) => event.type === "study.scout_sent")?.payload).toMatchObject({
        localDate: "2026-10-26",
        picks: 1,
      });
    })
  );

  it.effect("researches news and syllabus changes alongside exams", () =>
    Effect.gen(function* () {
      const queries: string[] = [];
      yield* sweep({ search: searchRecorder(queries) });
      expect(queries.some((query) => query.includes("最新进展 新闻"))).toBe(true);
      expect(queries.some((query) => query.includes("考试大纲 变化"))).toBe(true);
    })
  );

  it.effect("reports why a preview cannot run without a search key", () =>
    Effect.gen(function* () {
      const result: StudyScoutRunResult = yield* Effect.gen(function* () {
        yield* seedScout();
        const worker = yield* StudyScoutWorker;
        return yield* worker.preview({ goalId: "goal-1", localDate: "2026-10-26", profileId: "profile-1" });
      }).pipe(Effect.provide(makeLayer({ provider: null })));
      expect(result.available).toBe(false);
      expect(result.reason).toContain("缺少搜索服务密钥");
      expect(result.picks).toEqual([]);
    })
  );

  it.effect("stays quiet when the goal turns scouting off", () =>
    Effect.gen(function* () {
      const telegramCalls: Call[] = [];
      const queries: string[] = [];
      const { result } = yield* sweep(
        { telegramCalls, search: searchRecorder(queries) },
        { studyConfig: { ...studyConfig, scout: { enabled: false, minRerankScore: 1.5, perDay: 2, siteAllowlist: [] } } }
      );
      expect(result).toMatchObject({ delivered: 0, goalCount: 0 });
      expect(queries).toHaveLength(0);
      expect(telegramCalls).toHaveLength(0);
    })
  );

  it.effect("researches the weakest lesson before a strong one", () =>
    Effect.gen(function* () {
      const queries: string[] = [];
      yield* sweep(
        { search: searchRecorder(queries) },
        {
          mastery: [
            { planNodeId: "lesson-1", score: 0.3 },
            { planNodeId: "lesson-2", score: 0.95 },
          ],
          nodes: [
            { ...node, id: "lesson-2", order: 1, title: "架构评估" },
            { ...node, title: "质量属性战术" },
          ],
          sessions: [
            {
              ...session,
              completedAt: "2026-09-01T12:00:00.000Z",
              planNodeId: "lesson-2",
              scheduledFor: "2026-09-01T20:30",
              status: "completed",
            },
          ],
        }
      );
      expect(queries[0]).toContain("质量属性战术");
      expect(queries[0]).not.toContain("架构评估");
    })
  );

  it.effect("stays quiet outside the pre-window slot", () =>
    Effect.gen(function* () {
      const telegramCalls: Call[] = [];
      const { result } = yield* sweep({ telegramCalls }, undefined, new Date("2026-10-26T12:00:00.000Z"));
      expect(result.digestCount).toBe(0);
      expect(telegramCalls).toHaveLength(0);
    })
  );

  it.effect("yields the budget to nudges that already went out today", () =>
    Effect.gen(function* () {
      const telegramCalls: Call[] = [];
      const { result } = yield* sweep(
        { telegramCalls },
        {
          events: Array.from({ length: 3 }, (_, index) => ({
            createdAt: "2026-10-26T11:00:00.000Z",
            payload: { dedupeKey: `session_due:${index}` },
            type: "study.nudge_sent",
          })),
        }
      );
      expect(result.digestCount).toBe(0);
      expect(telegramCalls).toHaveLength(0);
    })
  );

  it.effect("respects quiet hours", () =>
    Effect.gen(function* () {
      const { result } = yield* sweep(
        {},
        {
          studyConfig: { ...studyConfig, quietHours: { end: "20:00", start: "19:00" } },
        }
      );
      expect(result.digestCount).toBe(0);
    })
  );

  it.effect("does not deliver twice on the same local date", () =>
    Effect.gen(function* () {
      const { result } = yield* sweep(
        {},
        {
          events: [{ createdAt: "2026-10-26T11:40:00.000Z", payload: { localDate: "2026-10-26" }, type: "study.scout_sent" }],
        }
      );
      expect(result.digestCount).toBe(0);
    })
  );

  it.effect("stays silent when no search provider is configured", () =>
    Effect.gen(function* () {
      const queries: string[] = [];
      const { events, result } = yield* sweep({ provider: null, search: searchRecorder(queries) });
      expect(result.digestCount).toBe(0);
      expect(queries).toHaveLength(0);
      expect(events.some((event) => event.type === "study.scout_sent")).toBe(false);
    })
  );

  it.effect("records a run without picks instead of sending an empty digest", () =>
    Effect.gen(function* () {
      const telegramCalls: Call[] = [];
      const { events, result } = yield* sweep({
        telegramCalls,
        search: searchRecorder([], []),
      });
      expect(result.digestCount).toBe(0);
      expect(telegramCalls).toHaveLength(0);
      expect(events.some((event) => event.type === "study.scout_run")).toBe(true);
    })
  );

  it.effect("skips goals without channels", () =>
    Effect.gen(function* () {
      const queries: string[] = [];
      const { result } = yield* sweep({ search: searchRecorder(queries) }, { studyConfig: { ...studyConfig, channels: [] } });
      expect(result.goalCount).toBe(0);
      expect(queries).toHaveLength(0);
    })
  );
});
