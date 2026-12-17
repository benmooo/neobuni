import type { StudyGoalConfig, StudyScoutCandidate, StudyScoutRunResult, StudyScoutSettings } from "@neobuni/contracts";
import { addMinutesToClock, localClockInTimeZone, localDateInTimeZone } from "@neobuni/core";
import {
  appendEvent,
  Database,
  type DbFailure,
  getLatestStudyPlan,
  getStudyGoalConfig,
  listActiveProfiles,
  listEvents,
  listGoals,
  listStudyMastery,
  listStudySessions,
} from "@neobuni/db";
import { Clock, Context, Effect, Layer } from "effect";

import { AppConfig, type StudyScoutConfig } from "../config";
import { runWorkerLoop } from "../effect/worker-loop";
import { DiscordService } from "../integrations/discord";
import { FeishuService } from "../integrations/feishu";
import { QqService } from "../integrations/qq";
import { TelegramService } from "../integrations/telegram";
import { WebSearchService } from "../integrations/web/provider";
import { ProviderService } from "../providers/ProviderService";
import { countNudgesOnDate, type StudyNudgeEvent } from "./nudge-service";
import { resolveStudyReasoningConfig } from "./reasoning-config";
import { deliverText, isWithinQuietHours } from "./reminder-worker";
import {
  buildScoutProfile,
  buildScoutQueries,
  collectCandidates,
  filterCandidates,
  rankCandidates,
  type ScoutCandidate,
  type ScoutFeedback,
  type ScoutPick,
} from "./scout-service";

interface StudyScoutSweepInput {
  config?: StudyScoutConfig;
  now?: Date;
}
interface StudyScoutSweepResult {
  delivered: number;
  digestCount: number;
  failed: number;
  goalCount: number;
}
interface ScoutGoalRunResult {
  available: boolean;
  candidateCount: number;
  candidates: ScoutCandidate[];
  errors: string[];
  picks: ScoutPick[];
  queryCount: number;
}
interface StudyScoutForGoalInput {
  config: StudyScoutConfig;
  events: StudyNudgeEvent[];
  goalId: string;
  localDate: string;
  profileId: string;
  settings?: Partial<StudyScoutSettings>;
}
interface StudyScoutPreviewInput {
  goalId: string;
  localDate: string;
  profileId: string;
  settings?: Partial<StudyScoutSettings>;
}
interface StudyScoutWorkerShape {
  readonly preview: (input: StudyScoutPreviewInput) => Effect.Effect<StudyScoutRunResult, DbFailure>;
  readonly runForGoal: (input: StudyScoutForGoalInput) => Effect.Effect<ScoutGoalRunResult, DbFailure>;
  readonly runLoop: Effect.Effect<void>;
  readonly runSweep: (input?: StudyScoutSweepInput) => Effect.Effect<StudyScoutSweepResult, DbFailure>;
}

const PRE_WINDOW_MINUTES = 30;
const MISSING_PROVIDER_REASON = "缺少搜索服务密钥：请在「记忆理解与路由」里配置 DeepSeek 的 API Key。";
const MAX_DIGEST_ITEMS = 3;
const DIGEST_ID_LENGTH = 8;
const DIGEST_WHY_LIMIT = 40;
const DIGEST_SUMMARY_LIMIT = 120;
const KIND_LABELS: Record<ScoutPick["kind"], string> = { article: "文章", news: "新闻", outline: "大纲", "past-exam": "真题" };

const isWithinScoutWindow = (input: { config: StudyGoalConfig; localClock: string }): boolean => {
  const windowStart = addMinutesToClock(input.config.studyWindow.start, -PRE_WINDOW_MINUTES);
  return input.localClock >= windowStart && input.localClock < input.config.studyWindow.start;
};
const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : typeof error === "object" && error !== null && "message" in error ? String(error.message) : String(error);
const feedbackOf = (events: StudyNudgeEvent[]): ScoutFeedback[] =>
  events
    .filter((event) => event.type === "study.scout_feedback")
    .map((event) => {
      const payload = event.payload ?? {};
      return {
        action: payload.action === "skip" ? "skip" : "later",
        host: typeof payload.host === "string" ? payload.host : "",
        localDate: typeof payload.localDate === "string" ? payload.localDate : event.createdAt.slice(0, 10),
        topicKey: typeof payload.topicKey === "string" ? payload.topicKey : "",
      } satisfies ScoutFeedback;
    });
const deliveredUrlsOf = (events: StudyNudgeEvent[]): string[] =>
  events
    .filter((event) => event.type === "study.scout_sent")
    .flatMap((event) => {
      const items = event.payload?.items;
      return Array.isArray(items)
        ? items
            .map((item) => (typeof (item as { url?: unknown }).url === "string" ? (item as { url: string }).url : null))
            .filter((url): url is string => url !== null)
        : [];
    });
const sentOnDate = (events: StudyNudgeEvent[], localDate: string): boolean =>
  events.some((event) => event.type === "study.scout_sent" && (event.payload?.localDate === localDate || event.createdAt.slice(0, 10) === localDate));

const digestText = (input: { localDate: string; picks: ScoutPick[] }): string => {
  const lines = [`📚 今日精选材料 · ${input.picks.length} 条`, ""];
  input.picks.forEach((pick, index) => {
    lines.push(`${index + 1}. ${pick.title}`);
    lines.push(`${pick.host} · ${pick.publishedAt ? pick.publishedAt.slice(0, 10) : "无日期"} · ${KIND_LABELS[pick.kind]}`);
    lines.push(`为什么值得看：${pick.why.slice(0, DIGEST_WHY_LIMIT)}`);
    const summary = pick.summary ?? pick.snippet;
    if (summary) {
      lines.push(
        summary
          .replaceAll("\n", " ")
          .replaceAll(/\s{2,}/g, " ")
          .trim()
          .slice(0, DIGEST_SUMMARY_LIMIT)
      );
    }
    lines.push("");
  });
  lines.push("收藏会自动进知识库，出题会写进这一节的检查项。");
  return lines.join("\n");
};
const digestIdOf = (): string => {
  const bytes = new Uint8Array(DIGEST_ID_LENGTH / 2);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
};
const scaffoldKeyboard = (input: { digestId: string; picks: ScoutPick[] }) => {
  const buttons = (action: "save" | "quiz" | "skip", label: string) =>
    input.picks.map((_, index) => ({ callback_data: `sc:${action}:${index}:${input.digestId}`, text: `${label} ${index + 1}` }));
  return {
    inline_keyboard: [
      buttons("save", "收藏"),
      buttons("quiz", "出题"),
      buttons("skip", "不感兴趣"),
      [{ callback_data: `sc:later:0:${input.digestId}`, text: "过几天再看" }],
    ].filter((row) => row.length > 0),
  };
};
const emptyRun = (): ScoutGoalRunResult => ({ available: true, candidateCount: 0, candidates: [], errors: [], picks: [], queryCount: 0 });
const toContract = ({ confidence, host, kind, publishedAt, summary, title, topicKey, topicLabel, url, why }: ScoutPick): StudyScoutCandidate => ({
  confidence,
  host,
  kind,
  publishedAt,
  summary,
  title,
  topicKey,
  topicLabel,
  url,
  why,
});

export class StudyScoutWorker extends Context.Service<StudyScoutWorker, StudyScoutWorkerShape>()("@neobuni/server/StudyScoutWorker") {
  static readonly layer: Layer.Layer<
    StudyScoutWorker,
    never,
    AppConfig | Database | DiscordService | FeishuService | ProviderService | QqService | TelegramService | WebSearchService
  > = Layer.effect(
    StudyScoutWorker,
    Effect.gen(function* () {
      const appConfig = yield* AppConfig;
      const database = yield* Database;
      const providerService = yield* ProviderService;
      const web = yield* WebSearchService;
      const services = {
        telegram: yield* TelegramService,
        discord: yield* DiscordService,
        feishu: yield* FeishuService,
        qq: yield* QqService,
      };
      const config = appConfig.workers.studyScout;
      const maxPerDay = appConfig.workers.studyReminder.maxPerDay;

      const runForGoal = Effect.fn("StudyScoutWorker.runForGoal")(function* (input: StudyScoutForGoalInput) {
        const plan = yield* getLatestStudyPlan({ goalId: input.goalId, status: "active" });
        if (!plan) {
          return emptyRun();
        }
        const provider = yield* web.resolveProvider(input.profileId);
        if (!provider) {
          return { ...emptyRun(), available: false, errors: [MISSING_PROVIDER_REASON] };
        }
        const reasoning = yield* resolveStudyReasoningConfig(input.profileId);
        const [sessions, mastery] = yield* Effect.all([listStudySessions(input.goalId), listStudyMastery(input.goalId)], { concurrency: "unbounded" });
        const profile = buildScoutProfile({
          localDate: input.localDate,
          masteryByNode: Object.fromEntries(mastery.map((row) => [row.planNodeId, row.score])),
          nodes: plan.nodes,
          sessions,
        });
        const queries = buildScoutQueries({ allowlist: input.settings?.siteAllowlist, localDate: input.localDate, profile });
        const searchResults = yield* Effect.forEach(
          queries,
          (query) => {
            const onSearchError = (error: unknown) => {
              const message = errorMessage(error);
              return appendEvent(input.profileId, "study.scout_error", { goalId: input.goalId, message, queryId: query.id }).pipe(
                Effect.map(() => ({ ok: false as const, message, queryId: query.id }))
              );
            };
            return web.search({ count: 6, oriQuestion: query.topicLabel, provider, query: query.text }).pipe(
              Effect.map((result) => ({ ok: true as const, items: result.items as never[], queryId: query.id })),
              Effect.catchTags({
                ProviderError: onSearchError,
                ProviderRateLimitError: onSearchError,
                ProviderTimeoutError: onSearchError,
              })
            );
          },
          { concurrency: 3 }
        );
        const errors = searchResults.flatMap((result) => (result.ok ? [] : [`${result.queryId}: ${result.message}`]));
        const results = searchResults.flatMap((result) => (result.ok ? [{ items: result.items, queryId: result.queryId }] : []));
        const candidates = filterCandidates({
          candidates: collectCandidates({ queries, results }),
          deliveredUrls: deliveredUrlsOf(input.events),
          feedback: feedbackOf(input.events),
          localDate: input.localDate,
          minRerankScore: input.settings?.minRerankScore ?? input.config.minRerankScore,
        });
        if (candidates.length === 0) {
          return { available: true, candidateCount: 0, candidates, errors, picks: [], queryCount: queries.length };
        }
        const picks = reasoning ? yield* rankCandidates({ candidates, config: reasoning, localDate: input.localDate, profile }) : [];
        return {
          available: true,
          candidateCount: candidates.length,
          candidates,
          errors,
          picks: picks.slice(0, input.settings?.perDay ?? MAX_DIGEST_ITEMS),
          queryCount: queries.length,
        };
      });

      const withDeps = <A, E>(effect: Effect.Effect<A, E, Database | ProviderService>) =>
        effect.pipe(Effect.provideService(Database, database), Effect.provideService(ProviderService, providerService));
      const runForGoalBound = (input: StudyScoutForGoalInput) => withDeps(runForGoal(input));

      const preview = Effect.fn("StudyScoutWorker.preview")(function* (input: StudyScoutPreviewInput) {
        const events = (yield* listEvents(input.profileId)) as unknown as StudyNudgeEvent[];
        const result = yield* runForGoal({
          config,
          events,
          goalId: input.goalId,
          localDate: input.localDate,
          profileId: input.profileId,
          settings: input.settings,
        });
        return {
          available: result.available,
          candidateCount: result.candidateCount,
          errors: result.errors,
          localDate: input.localDate,
          picks: result.picks.map(toContract),
          queryCount: result.queryCount,
          reason: result.available ? null : (result.errors[0] ?? MISSING_PROVIDER_REASON),
        };
      });
      const previewBound = (input: StudyScoutPreviewInput) => withDeps(preview(input));

      const runSweep = Effect.fn("StudyScoutWorker.runSweep")(function* (input?: StudyScoutSweepInput) {
        const effectiveConfig = input?.config ?? config;
        if (!effectiveConfig.enabled) {
          return { delivered: 0, digestCount: 0, failed: 0, goalCount: 0 };
        }
        const now = input?.now ?? new Date(yield* Clock.currentTimeMillis);
        const profiles = yield* listActiveProfiles();
        const profileResults = yield* Effect.forEach(
          profiles,
          (profile) =>
            Effect.gen(function* () {
              const totals = { goalCount: 0, digestCount: 0, delivered: 0, failed: 0 };
              const goals = yield* listGoals(profile.id, "active");
              for (const goal of goals) {
                const studyConfig = yield* getStudyGoalConfig(goal.id);
                if (!studyConfig || studyConfig.channels.length === 0 || studyConfig.scout?.enabled === false) {
                  continue;
                }
                totals.goalCount += 1;
                if (isWithinQuietHours(studyConfig, now)) {
                  continue;
                }
                const localDate = localDateInTimeZone(now, studyConfig.timezone);
                if (!isWithinScoutWindow({ config: studyConfig, localClock: localClockInTimeZone(now, studyConfig.timezone) })) {
                  continue;
                }
                const events = (yield* listEvents(profile.id)) as unknown as StudyNudgeEvent[];
                if (sentOnDate(events, localDate)) {
                  continue;
                }
                if (maxPerDay - countNudgesOnDate(events, localDate, studyConfig.timezone) <= 0) {
                  continue;
                }
                const result = yield* runForGoal({
                  config: effectiveConfig,
                  events,
                  goalId: goal.id,
                  localDate,
                  profileId: profile.id,
                  settings: studyConfig.scout,
                });
                if (result.picks.length === 0) {
                  yield* appendEvent(profile.id, "study.scout_run", { candidates: result.candidates.length, goalId: goal.id, localDate, picks: 0 });
                  continue;
                }
                const digestId = digestIdOf();
                const delivery = yield* deliverText(services, {
                  channels: studyConfig.channels,
                  noun: "digests",
                  profileId: profile.id,
                  replyMarkup: scaffoldKeyboard({ digestId, picks: result.picks }),
                  text: digestText({ localDate, picks: result.picks }),
                });
                totals.digestCount += 1;
                totals.delivered += delivery.delivered;
                totals.failed += delivery.errors.length;
                yield* appendEvent(profile.id, delivery.delivered > 0 ? "study.scout_sent" : "study.scout_error", {
                  candidates: result.candidates.length,
                  digestId,
                  errors: delivery.errors,
                  goalId: goal.id,
                  items: result.picks.map((pick) => ({ host: pick.host, kind: pick.kind, title: pick.title, topicKey: pick.topicKey, url: pick.url })),
                  localDate,
                  picks: result.picks.length,
                });
              }
              return totals;
            }),
          { concurrency: 4 }
        );
        return profileResults.reduce(
          (total, result) => ({
            delivered: total.delivered + result.delivered,
            digestCount: total.digestCount + result.digestCount,
            failed: total.failed + result.failed,
            goalCount: total.goalCount + result.goalCount,
          }),
          { delivered: 0, digestCount: 0, failed: 0, goalCount: 0 }
        );
      });

      const runSweepBound = (input?: StudyScoutSweepInput) => withDeps(runSweep(input));
      const runLoop = config.enabled
        ? runWorkerLoop({ name: "study-scout", tickMs: config.tickMs, tick: runSweepBound({ config }).pipe(Effect.asVoid) })
        : Effect.logInfo("[buni/study-scout] disabled").pipe(Effect.asVoid);

      return StudyScoutWorker.of({ preview: previewBound, runForGoal: runForGoalBound, runSweep: runSweepBound, runLoop });
    })
  );
}

const previewStudyScout = (input: StudyScoutPreviewInput) =>
  Effect.gen(function* () {
    const worker = yield* StudyScoutWorker;
    return yield* worker.preview(input);
  });
const runStudyScoutForGoal = (input: StudyScoutForGoalInput) =>
  Effect.gen(function* () {
    const worker = yield* StudyScoutWorker;
    return yield* worker.runForGoal(input);
  });
const runStudyScoutSweep = (input?: StudyScoutSweepInput) =>
  Effect.gen(function* () {
    const worker = yield* StudyScoutWorker;
    return yield* worker.runSweep(input);
  });

export type {
  ScoutGoalRunResult,
  StudyScoutConfig,
  StudyScoutForGoalInput,
  StudyScoutPreviewInput,
  StudyScoutSweepInput,
  StudyScoutSweepResult,
  StudyScoutWorkerShape,
};
export { digestText, isWithinScoutWindow, previewStudyScout, runStudyScoutForGoal, runStudyScoutSweep };
