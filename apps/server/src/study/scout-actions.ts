import {
  AdapterError,
  array,
  boundedString,
  defaulted,
  literals,
  nullable,
  Schema,
  type StudyCheckSpec,
  type StudyLessonEnrichment,
  type StudyPlanNode,
  trimmedString,
} from "@neobuni/contracts";
import { appendEvent, type Database, getLatestStudyPlan, listEvents, updateStudyNodeEnrichment } from "@neobuni/db";
import { Context, Effect, Option } from "effect";

import { decodeModelJson } from "../digest/llm-json";
import { WebSearchService } from "../integrations/web/provider";
import { ProviderService } from "../providers/ProviderService";
import { saveWebPageToKnowledge } from "../web/save-web-page-to-knowledge";
import type { StudyNudgeEvent } from "./nudge-service";
import { resolveStudyReasoningConfig } from "./reasoning-config";

const ACTIONS = ["later", "quiz", "save", "skip"] as const;
const QUIZ_CHECK_COUNT = 3;
const QUIZ_MAX_CHECKS = 6;
const QUIZ_SOURCE_CHAR_LIMIT = 6000;
const QUIZ_MAX_TOKENS = 700;
const QUIZ_MIN_CHECKS = 3;
const RESOURCE_LIMIT = 8;
type ScoutAction = (typeof ACTIONS)[number];
interface ScoutDigestItem {
  host: string;
  kind: string;
  title?: string;
  topicKey: string;
  url: string;
}
interface ScoutActionInput {
  action: ScoutAction;
  digestId: string;
  index: number;
  now?: Date;
  profileId: string;
}
interface ScoutActionResult {
  ack: string;
  stale?: boolean;
  text: string;
}
type SavePageInput = Parameters<typeof saveWebPageToKnowledge>[0];

class StudyPageSaver extends Context.Service<
  StudyPageSaver,
  { readonly save: (input: SavePageInput) => Effect.Effect<{ documentId?: string }, AdapterError> }
>()("@neobuni/server/study/StudyPageSaver") {}

const parseScoutCallback = (data: string): { action: ScoutAction; digestId: string; index: number } | null => {
  const [scope, action, rawIndex, digestId] = data.split(":");
  const index = /^\d{1,2}$/.test(rawIndex ?? "") ? Number(rawIndex) : -1;
  if (
    scope !== "sc" ||
    !digestId ||
    !ACTIONS.includes(action as ScoutAction) ||
    !/^[0-9a-f]{8,32}$/.test(digestId) ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= 32
  ) {
    return null;
  }
  return { action: action as ScoutAction, digestId, index };
};
const scoutCallbackData = (input: { action: ScoutAction; digestId: string; index: number }): string => `sc:${input.action}:${input.index}:${input.digestId}`;

const digestOf = (events: StudyNudgeEvent[], digestId: string): { goalId: string; items: ScoutDigestItem[]; localDate: string } | null => {
  const event = [...events].reverse().find((entry) => entry.type === "study.scout_sent" && entry.payload?.digestId === digestId);
  if (!event) {
    return null;
  }
  const rawItems = Array.isArray(event.payload?.items) ? (event.payload.items as Record<string, unknown>[]) : [];
  return {
    goalId: typeof event.payload?.goalId === "string" ? event.payload.goalId : "",
    items: rawItems
      .filter((item) => typeof item.url === "string" && typeof item.topicKey === "string")
      .map((item) => ({
        host: typeof item.host === "string" ? item.host : "",
        kind: typeof item.kind === "string" ? item.kind : "article",
        title: typeof item.title === "string" ? item.title : undefined,
        topicKey: item.topicKey as string,
        url: item.url as string,
      })),
    localDate: typeof event.payload?.localDate === "string" ? event.payload.localDate : event.createdAt.slice(0, 10),
  };
};

const alreadyHandled = (input: { action: ScoutAction; digestId: string; events: StudyNudgeEvent[]; index: number }): boolean => {
  const type = input.action === "save" ? "study.scout_saved" : input.action === "quiz" ? "study.scout_quiz" : "study.scout_feedback";
  return input.events.some((event) => event.type === type && event.payload?.digestId === input.digestId && event.payload?.index === input.index);
};

const lessonOf = (goalId: string, item: ScoutDigestItem) =>
  Effect.gen(function* () {
    if (!goalId) {
      return null;
    }
    const plan = yield* getLatestStudyPlan({ goalId, status: "active" });
    return plan?.nodes.find((entry) => entry.id === item.topicKey) ?? null;
  });

const quizResponseSchema = Schema.Struct({
  checks: array(
    Schema.Struct({
      answerKey: defaulted(nullable(boundedString({ max: 4000 })), null),
      kind: defaulted(literals(["recall", "case", "essay"]), "case"),
      prompt: trimmedString({ min: 1, max: 4000 }),
      rubric: defaulted(nullable(boundedString({ max: 8000 })), null),
    }),
    { min: 1 }
  ),
});
const buildQuizMessages = (input: { content: string; topicLabel: string }): Array<{ role: "system" | "user"; content: string }> => [
  {
    role: "system",
    content: [
      "你是「系统架构设计师」考试的出题助手。",
      "根据给出的文章，出 3 道题：1 道 recall（回忆概念），2 道 case（案例分析，要求迁移应用）。",
      "每题 prompt 不超过 60 字，rubric 不超过 40 字，recall 题给 answerKey。",
      "只考文章里真实出现的内容，不要编造数据。",
      '只输出 JSON：{"checks":[{"kind":"recall","prompt":"","rubric":"","answerKey":""}]}',
    ].join("\n"),
  },
  { role: "user", content: `主题：${input.topicLabel}\n\n文章：\n${input.content.slice(0, QUIZ_SOURCE_CHAR_LIMIT)}` },
];

const toCheckSpecs = (raw: string): StudyCheckSpec[] | null => {
  const parsed = decodeModelJson(quizResponseSchema, raw);
  return Option.isSome(parsed)
    ? parsed.value.checks.slice(0, QUIZ_CHECK_COUNT).map((check) => ({
        answerKey: check.answerKey,
        id: crypto.randomUUID(),
        kind: check.kind,
        prompt: check.prompt,
        rubric: check.rubric,
      }))
    : null;
};
const mergeChecks = (enrichment: StudyLessonEnrichment | null | undefined, specs: StudyCheckSpec[], existing: StudyCheckSpec[]): StudyCheckSpec[] => {
  const base = enrichment?.checkSpecs ?? existing;
  const seen = new Set(base.map((spec) => spec.prompt));
  const merged = [...base];
  for (const spec of specs) {
    if (merged.length >= QUIZ_MAX_CHECKS) {
      break;
    }
    if (!seen.has(spec.prompt)) {
      seen.add(spec.prompt);
      merged.push(spec);
    }
  }
  return merged;
};
const appLink = (goalId: string, planNodeId: string): string | null => {
  const base = process.env.NEOBUNI_APP_URL?.trim();
  return base ? `${base.replace(/\/$/u, "")}/study/${goalId}/lesson/${planNodeId}?tab=checks` : null;
};
const withResource = (node: StudyPlanNode, url: string): StudyLessonEnrichment => {
  const base: StudyLessonEnrichment = node.enrichment ?? {
    checkSpecs: node.checkSpecs.slice(0, QUIZ_MAX_CHECKS),
    enrichedAt: new Date().toISOString(),
    howText: node.howText ?? "先读材料，再回头做这一节的检查项。",
    material: null,
    objective: node.objective ?? node.title,
    resources: node.resources,
    source: "llm",
    whatText: node.whatText ?? node.title,
  };
  return { ...base, resources: [...new Set([...base.resources, url])].slice(0, RESOURCE_LIMIT) };
};

const savePage = (input: SavePageInput) =>
  Effect.gen(function* () {
    const saver = yield* Effect.serviceOption(StudyPageSaver);
    if (Option.isSome(saver)) {
      return yield* saver.value.save(input);
    }
    const result = saveWebPageToKnowledge(input) as unknown;
    if (Effect.isEffect(result)) {
      return yield* result as Effect.Effect<{ documentId?: string }>;
    }
    return yield* Effect.tryPromise({
      try: () => result as Promise<{ documentId?: string }>,
      catch: (cause) => new AdapterError({ operation: "saveWebPageToKnowledge", cause }),
    });
  });

const applySave = Effect.fnUntraced(function* (input: {
  digest: { goalId: string };
  digestId: string;
  index: number;
  item: ScoutDigestItem;
  profileId: string;
}) {
  const web = yield* WebSearchService;
  const provider = yield* web.resolveProvider(input.profileId);
  if (!provider) {
    return { ack: "还没有配置搜索服务的密钥，暂时存不了。", text: "收藏失败：缺少搜索服务密钥。" };
  }
  const page = yield* web.fetchPage({ provider, url: input.item.url });
  const node = yield* lessonOf(input.digest.goalId, input.item);
  const saved = yield* savePage({
    document: page.document,
    profileId: input.profileId,
    title: input.item.title ?? page.document.title ?? input.item.url,
    trustLevel: "imported",
    url: input.item.url,
  });
  yield* appendEvent(input.profileId, "study.scout_saved", {
    digestId: input.digestId,
    documentId: saved.documentId ?? null,
    goalId: input.digest.goalId || null,
    index: input.index,
    lessonTitle: node?.title ?? null,
    planNodeId: node?.id ?? null,
    url: input.item.url,
  });
  const attached = node ? withResource(node, input.item.url) : null;
  const usable = node && attached && attached.checkSpecs.length >= QUIZ_MIN_CHECKS ? attached : null;
  if (node && usable) {
    yield* updateStudyNodeEnrichment({ enrichment: usable, planNodeId: node.id });
  }
  const title = input.item.title ?? input.item.url;
  return {
    ack: node && usable ? `已收藏到「${node.title}」的资料里。` : "已收藏到知识库。",
    text: node && usable ? `已收藏到「${node.title}」：${title}` : `已收藏：${title}`,
  };
});

const applyQuiz = Effect.fnUntraced(function* (input: {
  digest: { goalId: string };
  digestId: string;
  index: number;
  item: ScoutDigestItem;
  profileId: string;
}) {
  const web = yield* WebSearchService;
  const provider = yield* web.resolveProvider(input.profileId);
  if (!provider) {
    return { ack: "还没有配置搜索服务的密钥。", text: "出题失败：缺少搜索服务密钥。" };
  }
  const node = yield* lessonOf(input.digest.goalId, input.item);
  if (!node) {
    return { ack: "找不到对应的课节。", stale: true, text: "出题失败：课节不存在。" };
  }
  const page = yield* web.fetchPage({ provider, url: input.item.url });
  const content = page.document.markdown || page.document.plainText;
  const reasoning = yield* resolveStudyReasoningConfig(input.profileId);
  if (!reasoning) {
    return { ack: "还没有配置模型密钥。", text: "出题失败：缺少模型密钥。" };
  }
  const providerService = yield* ProviderService;
  const raw = yield* providerService.createChatCompletion(reasoning, buildQuizMessages({ content, topicLabel: node.title }), {
    maxTokens: QUIZ_MAX_TOKENS,
    temperature: 0.2,
  });
  const specs = toCheckSpecs(raw);
  if (!specs || specs.length === 0) {
    return { ack: "这次没能生成题目，稍后再试。", text: "出题失败：模型输出无法解析。" };
  }
  const merged = mergeChecks(node.enrichment, specs, node.checkSpecs);
  const enrichment: StudyLessonEnrichment = node.enrichment
    ? { ...node.enrichment, checkSpecs: merged }
    : {
        checkSpecs: merged.slice(0, QUIZ_MAX_CHECKS),
        enrichedAt: new Date().toISOString(),
        howText: node.howText ?? "先读材料，再做这 3 道延伸题。",
        material: null,
        objective: node.objective ?? node.title,
        resources: node.resources,
        source: "llm",
        whatText: node.whatText ?? node.title,
      };
  yield* updateStudyNodeEnrichment({ enrichment, planNodeId: node.id });
  yield* appendEvent(input.profileId, "study.scout_quiz", {
    digestId: input.digestId,
    index: input.index,
    planNodeId: node.id,
    url: input.item.url,
  });
  const link = appLink(input.digest.goalId, node.id);
  return { ack: "已写进这一节的「互动自检」。", text: `已为「${node.title}」加了 3 道延伸题。${link ? `去练：${link}` : ""}` };
});

const applyStudyScoutAction = Effect.fn("study.scout.action")(function* (
  input: ScoutActionInput
): Effect.fn.Return<ScoutActionResult, unknown, Database | ProviderService | WebSearchService> {
  const events = yield* listEvents(input.profileId);
  const digest = digestOf(events, input.digestId);
  if (!digest) {
    return { ack: "这条精选已经过期，等下一次推荐。", stale: true, text: "精选已过期。" };
  }
  const item = digest.items[input.index];
  if (!item) {
    return { ack: "没有找到这条材料。", stale: true, text: "材料不存在。" };
  }
  if (alreadyHandled({ action: input.action, digestId: input.digestId, events, index: input.index })) {
    return { ack: "这一条已经处理过了。", text: "重复操作已忽略。" };
  }
  if (input.action === "save") {
    return yield* applySave({
      digest: { goalId: digest.goalId },
      digestId: input.digestId,
      index: input.index,
      item,
      profileId: input.profileId,
    });
  }
  if (input.action === "quiz") {
    return yield* applyQuiz({
      digest: { goalId: digest.goalId },
      digestId: input.digestId,
      index: input.index,
      item,
      profileId: input.profileId,
    });
  }
  yield* appendEvent(input.profileId, "study.scout_feedback", {
    action: input.action,
    digestId: input.digestId,
    host: item.host,
    index: input.index,
    localDate: digest.localDate,
    topicKey: item.topicKey,
    url: item.url,
  });
  return input.action === "skip"
    ? { ack: "好的，这类材料会少推。", text: "已记录：不感兴趣。" }
    : { ack: "记下了，这类材料过几天再推。", text: "已推迟：同一站点 7 天内不再推荐。" };
});

export type { SavePageInput, ScoutAction, ScoutActionInput, ScoutActionResult, ScoutDigestItem };
export { applyStudyScoutAction, mergeChecks, parseScoutCallback, StudyPageSaver, savePage, scoutCallbackData, toCheckSpecs };
