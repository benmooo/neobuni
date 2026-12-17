import type { StudyPlanNode, StudyScoutRunResult, StudyScoutSettings, StudySession } from "@neobuni/contracts";
import { addLocalDays, diffLocalDays } from "@neobuni/core";
import { appendEvent, type Database, getLatestStudyPlan, listEvents, listStudyMastery, listStudySessions } from "@neobuni/db";
import { Effect, Option, Schema } from "effect";

import { decodeModelJson } from "../digest/llm-json";
import { WebSearchService } from "../integrations/web/provider";
import type { WebSearchResultItem } from "../integrations/web/types";
import { type OpenAICompatibleConfig, ProviderService } from "../providers/ProviderService";
import { resolveStudyReasoningConfig } from "./reasoning-config";

const RECENT_SESSION_DAYS = 14;
const UPCOMING_SESSION_DAYS = 3;
const PROFILE_TOPIC_LIMIT = 6;
const TOPIC_KEYWORD_LIMIT = 4;
const MIN_RERANK_SCORE = 1.5;
const LOW_AUTHORITY_MIN_RERANK = 2.2;
const MIN_AUTHORITY = 2;
const RELAXED_CANDIDATE_TOP = 5;
const RELAXED_MIN_RERANK_SCORE = 1;
const ARTICLE_MAX_AGE_DAYS = 548;
const NEWS_MAX_AGE_DAYS = 365;
const OUTLINE_MAX_AGE_DAYS = 1095;
const EXAM_MAX_AGE_DAYS = 1095;
const RANKING_CANDIDATE_LIMIT = 8;
const MAX_PICKS = 3;
const MIN_CONFIDENCE = 0.5;
const SKIP_SUPPRESSION_DAYS = 30;
const LATER_REOFFER_DAYS = 7;
const QUERY_LIMIT = 8;
const RANKING_MAX_TOKENS = 700;
const RANKING_TEMPERATURE = 0.2;
const DEFAULT_SITE_ALLOWLIST = ["ruankao.org.cn", "github.com", "zhihu.com", "juejin.cn"];
const EXCLUDED_SITE_SUFFIXES = ["facebook.com", "pinterest.com", "x.com"];
const WEAK_MASTERY_THRESHOLD = 0.6;
const MISSING_PROVIDER_REASON = "缺少搜索服务密钥：请在「记忆理解与路由」里配置 DeepSeek 的 API Key。";

type ScoutTopicTag = "goal" | "recent" | "upcoming" | "weak";
type ScoutCandidateKind = "article" | "news" | "outline" | "past-exam";
type ScoutFeedbackAction = "later" | "skip";
interface ScoutTopic {
  key: string;
  keywords: string[];
  label: string;
  tag: ScoutTopicTag;
  weight: number;
}
interface ScoutProfile {
  topics: ScoutTopic[];
}
interface ScoutQuery {
  id: string;
  kind: ScoutCandidateKind;
  text: string;
  topicKey: string;
  topicLabel: string;
}
interface ScoutCandidate {
  authority: number | null;
  host: string;
  kind: ScoutCandidateKind;
  publishedAt: string | null;
  rerankScore: number | null;
  snippet: string | null;
  summary: string | null;
  title: string;
  topicKey: string;
  topicLabel: string;
  url: string;
}
interface ScoutFeedback {
  action: ScoutFeedbackAction;
  host: string;
  localDate: string;
  topicKey: string;
}
interface ScoutPick extends ScoutCandidate {
  confidence: number;
  why: string;
}

const emptyToNull = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
};
const normalizeUrl = (rawUrl: string): string | null => {
  try {
    const url = new URL(rawUrl.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }
    url.protocol = "https:";
    url.hash = "";
    url.hostname = url.hostname.toLowerCase();
    for (const key of [...url.searchParams.keys()]) {
      if (/^utm_|^share_/.test(key) || ["from", "ref", "spm"].includes(key)) {
        url.searchParams.delete(key);
      }
    }
    const search = url.searchParams.toString();
    const path = url.pathname.replace(/\/+$/, "");
    return `https://${url.hostname}${path}${search.length > 0 ? `?${search}` : ""}`;
  } catch {
    return null;
  }
};
const hostOf = (rawUrl: string): string => {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return "";
  }
};
const hostMatches = (host: string, suffix: string): boolean => host === suffix || host.endsWith(`.${suffix}`);
const isExcludedHost = (host: string): boolean => EXCLUDED_SITE_SUFFIXES.some((suffix) => hostMatches(host, suffix));
const daysBetween = (from: string, to: string): number | null => {
  if (!(from && to)) {
    return null;
  }
  const fromDate = from.slice(0, 10);
  const toDate = to.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(fromDate) && /^\d{4}-\d{2}-\d{2}$/.test(toDate) ? diffLocalDays(fromDate, toDate) : null;
};
const maxAgeDaysFor = (kind: ScoutCandidateKind): number =>
  kind === "past-exam" ? EXAM_MAX_AGE_DAYS : kind === "outline" ? OUTLINE_MAX_AGE_DAYS : kind === "news" ? NEWS_MAX_AGE_DAYS : ARTICLE_MAX_AGE_DAYS;
const topicKeywords = (node: StudyPlanNode): string[] =>
  [node.title.trim(), ...node.syllabusRefs.map((ref) => ref.trim())]
    .filter((keyword) => keyword.length > 0)
    .filter((keyword, index, list) => list.findIndex((other) => other.toLowerCase() === keyword.toLowerCase()) === index)
    .slice(0, TOPIC_KEYWORD_LIMIT);

const buildScoutProfile = (input: {
  masteryByNode?: Record<string, number>;
  nodes: StudyPlanNode[];
  sessions: StudySession[];
  localDate: string;
  limit?: number;
}): ScoutProfile => {
  const recentFrom = addLocalDays(input.localDate, -RECENT_SESSION_DAYS);
  const upcomingTo = addLocalDays(input.localDate, UPCOMING_SESSION_DAYS);
  const mastery = input.masteryByNode ?? {};
  const recentNodeIds = new Set(
    input.sessions
      .filter((session) => {
        const date = session.completedAt?.slice(0, 10);
        return session.status === "completed" && date !== undefined && date >= recentFrom && date <= input.localDate;
      })
      .map((session) => session.planNodeId)
  );
  const upcomingNodeIds = new Set(
    input.sessions
      .filter((session) => {
        const date = session.scheduledFor.slice(0, 10);
        return (session.status === "planned" || session.status === "in_progress") && date >= input.localDate && date <= upcomingTo;
      })
      .map((session) => session.planNodeId)
  );
  return {
    topics: input.nodes
      .filter((node) => node.kind === "lesson")
      .map((node) => {
        const score = mastery[node.id];
        const weak = score !== undefined && score < WEAK_MASTERY_THRESHOLD;
        const upcoming = upcomingNodeIds.has(node.id);
        const recent = recentNodeIds.has(node.id);
        const tag: ScoutTopicTag = weak ? "weak" : upcoming ? "upcoming" : recent ? "recent" : "goal";
        return {
          key: node.id,
          keywords: topicKeywords(node),
          label: node.title.trim(),
          tag,
          weight: 1 + (weak ? 2 : 0) + (upcoming ? 1.5 : 0) + (recent ? 1 : 0),
        } satisfies ScoutTopic;
      })
      .filter((topic) => topic.keywords.length > 0)
      .sort((left, right) => right.weight - left.weight)
      .slice(0, input.limit ?? PROFILE_TOPIC_LIMIT),
  };
};

const withExclusions = (query: string): string => `${query} -site:${EXCLUDED_SITE_SUFFIXES.join(" -site:")}`;
const buildScoutQueries = (input: { allowlist?: readonly string[]; localDate: string; maxQueries?: number; profile: ScoutProfile }): ScoutQuery[] => {
  const allowlist = input.allowlist && input.allowlist.length > 0 ? input.allowlist : DEFAULT_SITE_ALLOWLIST;
  const topics = input.profile.topics;
  if (topics.length === 0) {
    return [];
  }
  const rotation = Number(input.localDate.slice(8, 10)) % topics.length;
  const rotated = [...topics.slice(rotation), ...topics.slice(0, rotation)];
  const recentCutoff = addLocalDays(input.localDate, -365);
  const examCutoff = addLocalDays(input.localDate, -730);
  const site = allowlist[rotation % allowlist.length] ?? allowlist[0];
  const queries: ScoutQuery[] = [];
  for (const topic of rotated) {
    const keyword = topic.keywords[0] ?? topic.label;
    const base = { topicKey: topic.key, topicLabel: topic.label };
    const push = (suffix: string, kind: ScoutCandidateKind, text: string) =>
      queries.push({
        ...base,
        id: `${topic.key}:${suffix}`,
        kind,
        text: withExclusions(text),
      });
    push("analysis", "article", `${keyword} 深度分析 after:${examCutoff}`);
    push("site", "past-exam", `site:${site} ${keyword} 真题`);
    push("exam", "past-exam", `${keyword} 案例分析 真题 after:${examCutoff}`);
    push("practice", "article", `${keyword} 实践经验 踩坑 after:${recentCutoff}`);
    push("news", "news", `${keyword} 最新进展 新闻 after:${recentCutoff}`);
    push("outline", "outline", `${keyword} 考试大纲 变化 after:${examCutoff}`);
  }
  return queries.slice(0, input.maxQueries ?? QUERY_LIMIT);
};

const suppressionUntil = (feedback: ScoutFeedback): string =>
  addLocalDays(feedback.localDate, feedback.action === "skip" ? SKIP_SUPPRESSION_DAYS : LATER_REOFFER_DAYS);

const toCandidate = (input: { item: WebSearchResultItem; kind: ScoutCandidateKind; query: ScoutQuery }): ScoutCandidate | null => {
  const host = hostOf(input.item.url);
  if (host.length === 0 || isExcludedHost(host)) {
    return null;
  }
  return {
    authority: input.item.authority,
    host,
    kind: input.kind,
    publishedAt: input.item.publishedAt,
    rerankScore: input.item.rerankScore,
    snippet: emptyToNull(input.item.snippet),
    summary: emptyToNull(input.item.summary),
    title: input.item.title.trim(),
    topicKey: input.query.topicKey,
    topicLabel: input.query.topicLabel,
    url: input.item.url,
  };
};

const passesQualityGate = (input: { candidate: ScoutCandidate; minRerankScore: number; relaxed: boolean }): boolean => {
  const { authority, rerankScore: rerank } = input.candidate;
  const threshold = input.relaxed ? RELAXED_MIN_RERANK_SCORE : input.minRerankScore;
  if (rerank !== null && rerank < threshold) {
    return false;
  }
  if (authority === null || authority >= MIN_AUTHORITY) {
    return true;
  }
  return rerank !== null && rerank >= (authority === -1 ? LOW_AUTHORITY_MIN_RERANK : input.minRerankScore);
};
const isFreshEnough = (candidate: ScoutCandidate, localDate: string): boolean => {
  const age = daysBetween(candidate.publishedAt ?? "", localDate);
  return age === null ? (candidate.authority ?? 0) >= 3 : age <= maxAgeDaysFor(candidate.kind);
};

const filterCandidates = (input: {
  candidates: ScoutCandidate[];
  deliveredUrls?: string[];
  feedback?: ScoutFeedback[];
  localDate: string;
  minRerankScore?: number;
}): ScoutCandidate[] => {
  const delivered = new Set((input.deliveredUrls ?? []).map((url) => normalizeUrl(url) ?? url));
  const feedback = input.feedback ?? [];
  const seenUrls = new Set<string>();
  const hostCounts = new Map<string, number>();
  const selected: ScoutCandidate[] = [];
  const consider = (pool: ScoutCandidate[], relaxed: boolean) => {
    for (const candidate of pool) {
      if (selected.length >= RANKING_CANDIDATE_LIMIT) {
        return;
      }
      const normalized = normalizeUrl(candidate.url);
      const host = normalized === null ? "" : hostOf(normalized);
      const suppressed = feedback.some((entry) => entry.host === host && entry.topicKey === candidate.topicKey && suppressionUntil(entry) > input.localDate);
      if (
        normalized === null ||
        host.length === 0 ||
        isExcludedHost(host) ||
        seenUrls.has(normalized) ||
        delivered.has(normalized) ||
        suppressed ||
        !passesQualityGate({ candidate, minRerankScore: input.minRerankScore ?? MIN_RERANK_SCORE, relaxed }) ||
        !isFreshEnough(candidate, input.localDate) ||
        (hostCounts.get(host) ?? 0) >= 1
      ) {
        continue;
      }
      seenUrls.add(normalized);
      hostCounts.set(host, (hostCounts.get(host) ?? 0) + 1);
      selected.push({ ...candidate, host, url: normalized });
    }
  };
  const relaxedPool = [...input.candidates].sort((left, right) => (right.rerankScore ?? 0) - (left.rerankScore ?? 0)).slice(0, RELAXED_CANDIDATE_TOP);
  consider(input.candidates, false);
  consider(relaxedPool, true);
  return selected;
};

const collectCandidates = (input: { queries: ScoutQuery[]; results: Array<{ items: WebSearchResultItem[]; queryId: string }> }): ScoutCandidate[] => {
  const byQueryId = new Map(input.queries.map((query) => [query.id, query]));
  return input.results.flatMap((result) => {
    const query = byQueryId.get(result.queryId);
    return query
      ? result.items.flatMap((item) => {
          const candidate = toCandidate({ item, kind: query.kind, query });
          return candidate ? [candidate] : [];
        })
      : [];
  });
};

const rankingResponseSchema = Schema.Struct({ picks: Schema.Array(Schema.Unknown) });
const clampConfidence = (value: unknown): number => (typeof value !== "number" || Number.isNaN(value) ? 0 : Math.min(1, Math.max(0, value)));
const clampWhy = (value: unknown): string => (typeof value === "string" ? value.trim() : "").slice(0, 60);
const heuristicScore = (candidate: ScoutCandidate, localDate: string): number => {
  const age = daysBetween(candidate.publishedAt ?? "", localDate);
  const recency = age === null ? 0.3 : Math.max(0, 1 - age / ARTICLE_MAX_AGE_DAYS);
  return 0.6 * ((candidate.rerankScore ?? 0) / 3) + 0.25 * ((candidate.authority ?? 0) / 4) + 0.15 * recency;
};
const heuristicPicks = (candidates: ScoutCandidate[], localDate: string): ScoutPick[] =>
  candidates
    .map((candidate) => ({
      ...candidate,
      confidence: Math.min(1, heuristicScore(candidate, localDate)),
      why: candidate.summary?.slice(0, 60) ?? `和「${candidate.topicLabel}」直接相关。`,
    }))
    .sort((left, right) => right.confidence - left.confidence)
    .slice(0, MAX_PICKS)
    .filter((pick) => pick.confidence >= MIN_CONFIDENCE);

const buildRankingMessages = (input: { candidates: ScoutCandidate[]; profile: ScoutProfile }): Array<{ role: "system" | "user"; content: string }> => [
  {
    role: "system",
    content: [
      "你是学习材料的筛选助手。给定学习主题与候选网页，挑出最值得读的 1-3 条。",
      "判定标准：与主题直接相关、能加深理解或提供真题练习、来源可信、信息不是广告或列表页。",
      '只输出 JSON：{"picks":[{"index":0,"why":"不超过25字的中文理由","confidence":0.0}]}',
      "index 是候选的序号（从 0 开始），不要编造候选之外的序号。",
    ].join("\n"),
  },
  {
    role: "user",
    content: [
      `学习主题：${input.profile.topics.map((topic) => topic.label).join("、")}`,
      "候选：",
      ...input.candidates.map((candidate, index) =>
        `${index}. [${candidate.kind}] ${candidate.title} — ${candidate.host} · ${candidate.publishedAt?.slice(0, 10) ?? "无日期"} · ${candidate.summary ?? candidate.snippet ?? ""}`.slice(
          0,
          400
        )
      ),
    ].join("\n"),
  },
];

const rankCandidates = Effect.fn("study.scout.rankCandidates")(function* (input: {
  candidates: ScoutCandidate[];
  config: OpenAICompatibleConfig;
  profile: ScoutProfile;
  localDate: string;
}) {
  if (input.candidates.length === 0) {
    return [];
  }
  const provider = yield* ProviderService;
  const onRankError = (error: unknown) => Effect.logWarning("Study scout ranking provider failed; using heuristic picks", error).pipe(Effect.as(null));
  const raw = yield* provider
    .createChatCompletion(input.config, buildRankingMessages({ candidates: input.candidates, profile: input.profile }), {
      maxTokens: RANKING_MAX_TOKENS,
      temperature: RANKING_TEMPERATURE,
    })
    .pipe(
      Effect.catchTags({
        ProviderError: onRankError,
        ProviderRateLimitError: onRankError,
        ProviderTimeoutError: onRankError,
        ValidationError: onRankError,
      })
    );
  const decoded = raw === null ? Option.none() : decodeModelJson(rankingResponseSchema, raw);
  if (Option.isNone(decoded)) {
    return heuristicPicks(input.candidates, input.localDate);
  }
  const ranked: ScoutPick[] = [];
  for (const entry of decoded.value.picks) {
    const record = typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>) : {};
    const candidate = typeof record.index === "number" ? input.candidates[record.index] : undefined;
    const confidence = clampConfidence(record.confidence);
    if (candidate && confidence >= MIN_CONFIDENCE) {
      ranked.push({
        ...candidate,
        confidence,
        why: clampWhy(record.why) || `和「${candidate.topicLabel}」直接相关。`,
      });
    }
  }
  const unique = ranked.filter((pick, index, list) => list.findIndex((other) => other.url === pick.url) === index).slice(0, MAX_PICKS);
  return unique.length > 0 ? unique : heuristicPicks(input.candidates, input.localDate);
});

const errorMessage = (error: unknown): string =>
  error instanceof Error
    ? error.message
    : typeof error === "object" && error !== null && "message" in error && typeof error.message === "string"
      ? error.message
      : String(error);
const scoutMinRerankScore = (): number => {
  const value = process.env.NEOBUNI_STUDY_SCOUT_MIN_RERANK;
  const parsed = value ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 1.5;
};
type ScoutEvent = Effect.Success<ReturnType<typeof listEvents>>[number];
const scoutFeedbackOf = (events: ScoutEvent[]): ScoutFeedback[] =>
  events
    .filter((event) => event.type === "study.scout_feedback")
    .map((event) => {
      const payload = event.payload ?? {};
      return {
        action: payload.action === "skip" ? ("skip" as const) : ("later" as const),
        host: typeof payload.host === "string" ? payload.host : "",
        localDate: typeof payload.localDate === "string" ? payload.localDate : event.createdAt.slice(0, 10),
        topicKey: typeof payload.topicKey === "string" ? payload.topicKey : "",
      };
    });
const scoutDeliveredUrls = (events: ScoutEvent[]): string[] =>
  events
    .filter((event) => event.type === "study.scout_sent")
    .flatMap((event) => {
      const items = event.payload?.items;
      return Array.isArray(items)
        ? items.flatMap((item) => {
            const url = typeof item === "object" && item !== null && "url" in item ? item.url : null;
            return typeof url === "string" ? [url] : [];
          })
        : [];
    });

const previewStudyScout = Effect.fn("study.scout.preview")(function* (input: {
  goalId: string;
  localDate: string;
  profileId: string;
  settings?: StudyScoutSettings;
}): Effect.fn.Return<StudyScoutRunResult, unknown, Database | ProviderService | WebSearchService> {
  const result = (partial: Partial<StudyScoutRunResult>): StudyScoutRunResult => ({
    available: true,
    candidateCount: 0,
    errors: [],
    localDate: input.localDate,
    picks: [],
    queryCount: 0,
    reason: null,
    ...partial,
  });
  const web = yield* WebSearchService;
  const plan = yield* getLatestStudyPlan({ goalId: input.goalId, status: "active" });
  if (!plan) {
    return result({});
  }
  const provider = yield* web.resolveProvider(input.profileId);
  if (!provider) {
    return result({
      available: false,
      errors: [MISSING_PROVIDER_REASON],
      reason: MISSING_PROVIDER_REASON,
    });
  }
  const reasoning = yield* resolveStudyReasoningConfig(input.profileId);
  const [sessions, mastery, events] = yield* Effect.all([listStudySessions(input.goalId), listStudyMastery(input.goalId), listEvents(input.profileId)], {
    concurrency: "unbounded",
  });
  const profile = buildScoutProfile({
    localDate: input.localDate,
    masteryByNode: Object.fromEntries(mastery.map((row) => [row.planNodeId, row.score])),
    nodes: plan.nodes,
    sessions,
  });
  const queries = buildScoutQueries({ allowlist: input.settings?.siteAllowlist, localDate: input.localDate, profile });
  const errors: string[] = [];
  const results: Array<{ items: WebSearchResultItem[]; queryId: string }> = [];
  for (const query of queries) {
    const onSearchError = (error: unknown) => Effect.succeed({ ok: false as const, message: errorMessage(error) });
    const outcome = yield* web.search({ count: 6, oriQuestion: query.topicLabel, provider, query: query.text }).pipe(
      Effect.map((searchResult) => ({ ok: true as const, searchResult })),
      Effect.catchTags({
        ProviderError: onSearchError,
        ProviderRateLimitError: onSearchError,
        ProviderTimeoutError: onSearchError,
      })
    );
    if (outcome.ok) {
      results.push({ items: outcome.searchResult.items, queryId: query.id });
    } else {
      errors.push(`${query.id}: ${outcome.message}`);
      yield* appendEvent(input.profileId, "study.scout_error", {
        goalId: input.goalId,
        message: outcome.message,
        queryId: query.id,
      });
    }
  }
  const candidates = filterCandidates({
    candidates: collectCandidates({ queries, results }),
    deliveredUrls: scoutDeliveredUrls(events),
    feedback: scoutFeedbackOf(events),
    localDate: input.localDate,
    minRerankScore: input.settings?.minRerankScore ?? scoutMinRerankScore(),
  });
  if (candidates.length === 0) {
    return result({ errors, queryCount: queries.length });
  }
  const picks = reasoning ? yield* rankCandidates({ candidates, config: reasoning, localDate: input.localDate, profile }) : [];
  return result({
    candidateCount: candidates.length,
    errors,
    picks: picks.slice(0, input.settings?.perDay ?? 3).map((pick) => ({
      confidence: pick.confidence,
      host: pick.host,
      kind: pick.kind,
      publishedAt: pick.publishedAt,
      summary: pick.summary,
      title: pick.title,
      topicKey: pick.topicKey,
      topicLabel: pick.topicLabel,
      url: pick.url,
      why: pick.why,
    })),
    queryCount: queries.length,
  });
});

export type { ScoutCandidate, ScoutCandidateKind, ScoutFeedback, ScoutFeedbackAction, ScoutPick, ScoutProfile, ScoutQuery, ScoutTopic, ScoutTopicTag };
export {
  ARTICLE_MAX_AGE_DAYS,
  buildScoutProfile,
  buildScoutQueries,
  collectCandidates,
  DEFAULT_SITE_ALLOWLIST,
  EXAM_MAX_AGE_DAYS,
  filterCandidates,
  heuristicPicks,
  LATER_REOFFER_DAYS,
  MAX_PICKS,
  MIN_CONFIDENCE,
  MIN_RERANK_SCORE,
  normalizeUrl,
  previewStudyScout,
  rankCandidates,
  SKIP_SUPPRESSION_DAYS,
  suppressionUntil,
  WEAK_MASTERY_THRESHOLD,
};
