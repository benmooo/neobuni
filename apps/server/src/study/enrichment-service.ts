import type { StudyLessonEnrichment, StudyLessonMaterial, StudyPlanNode } from "@neobuni/contracts";

import { textbookSourceTitle } from "@neobuni/core";
import { Effect, Option, Schema } from "effect";

import { decodeModelJson } from "../digest/llm-json";
import { type OpenAICompatibleConfig, ProviderService } from "../providers/ProviderService";
import { resolveStudyReasoningConfig } from "./reasoning-config";
import { type RetrievedExcerpt, retrieveTextbookExcerpts, toMaterialExcerpts } from "./textbook-retrieval";

interface EnrichStudyLessonInput {
  desiredOutcome: string;
  goalTitle: string;
  node: StudyPlanNode;
  profileId: string;
}

const enrichmentResponseSchema = Schema.Struct({
  checkSpecs: Schema.Array(
    Schema.Struct({
      answerKey: Schema.NullOr(Schema.String.check(Schema.isMaxLength(4000))).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
      kind: Schema.Literals(["recall", "case"]),
      prompt: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(4000)),
      rubric: Schema.NullOr(Schema.String.check(Schema.isMaxLength(8000))).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
    })
  ).check(Schema.isMinLength(3), Schema.isMaxLength(3)),
  howText: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(4000)),
  objective: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(2000)),
  resources: Schema.Array(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(500)))
    .check(Schema.isMaxLength(8))
    .pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  whatText: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(8000)),
});
const materialResponseSchema = Schema.Struct({
  sections: Schema.Array(
    Schema.Struct({
      body: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(6000)),
      heading: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
    })
  ).check(Schema.isMinLength(1), Schema.isMaxLength(6)),
});
const ENRICHMENT_SYSTEM_PROMPT = `You are an expert coach for the Chinese 系统架构设计师 exam.

Rewrite ONE 30-45 minute lesson so it is concrete, exam-oriented, and immediately actionable.
- Keep the same topic and scope. Do not add unrelated subjects.
- "whatText" lists 3-5 specific concepts, one per line, at most 120 characters in total.
- "howText" is a timed study script (for example: 10 min read, 15 min draw, 10 min practice, 5 min recall), at most 120 characters.
- "objective" is at most 40 characters.
- Return exactly 3 checks: 1 recall check and 2 case/transfer checks.
- Each check "prompt" is at most 60 characters and each "rubric" is at most 40 characters.
- For the recall check, also provide a short "answerKey".
- "resources" is optional. Only include a resource when you are confident it exists; do not invent book page numbers or exam years.
- Write in Chinese. Be specific, but do not invent official facts.

Stay strictly inside those limits. Long answers get truncated and the whole lesson is discarded.

Return JSON only, with no markdown fences or extra prose:
{"objective":"...","whatText":"...","howText":"...","checkSpecs":[{"kind":"recall","prompt":"...","rubric":"...","answerKey":"..."},{"kind":"case","prompt":"...","rubric":"...","answerKey":null},{"kind":"case","prompt":"...","rubric":"...","answerKey":null}],"resources":["..."]}`;

const buildMaterialPrompt = (excerpts: { locator: string; text: string }[]) =>
  `你是一位软考「系统架构设计师」教材编写者。下面是从官方教材摘录的原文片段，每段开头是位置标记。

${excerpts.map((excerpt, index) => `[片段${index + 1}] ${excerpt.locator}\n${excerpt.text.slice(0, 500)}`).join("\n\n")}

请以这些原文为依据，写这节课的教材内容。要求：
- 只使用上面原文中的事实；原文没有的内容不要编造，尤其是数字、标准编号、版本号。
- 写成 3-4 个小节，标题从这些里选：概念讲解、怎么考、例题与思路、常见陷阱、记忆锚点。
- 每节 120-260 字，能直接读，不要列空泛的要点。
- 需要引用原文时，用「见 第N章 p.XXX」的格式，页码只能来自上面的位置标记。
- 用中文，不要 markdown 代码块。

只输出 JSON：
{"sections":[{"heading":"概念讲解","body":"..."}]}`;

const errorMessage = (error: unknown): string =>
  error instanceof Error
    ? error.message
    : typeof error === "object" && error !== null && "message" in error && typeof error.message === "string"
      ? error.message
      : String(error);

type MaterialStatus = "ok" | "no_sources" | "failed" | "not_requested";
type EnrichStudyLessonResult =
  | { status: "ok"; enrichment: StudyLessonEnrichment; materialStatus: MaterialStatus }
  | { status: "missing_provider" }
  | { status: "provider_error"; message: string };

const generateMaterial = Effect.fnUntraced(function* (input: {
  config: OpenAICompatibleConfig;
  excerpts: RetrievedExcerpt[];
  lessonTitle: string;
  objective: string;
}) {
  if (input.excerpts.length === 0) {
    return { material: null, status: "no_sources" as const };
  }
  const provider = yield* ProviderService;
  const messages = [
    { role: "system" as const, content: buildMaterialPrompt(input.excerpts) },
    { role: "user" as const, content: JSON.stringify({ lesson: { title: input.lessonTitle, objective: input.objective } }) },
  ];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const onAttemptError = (error: unknown) => Effect.logWarning(`Study material generation attempt ${attempt + 1} failed`, error).pipe(Effect.as(null));
    const text = yield* provider.createChatCompletion(input.config, messages, { maxTokens: 4000, temperature: attempt === 0 ? 0.2 : 0 }).pipe(
      Effect.catchTags({
        ProviderError: onAttemptError,
        ProviderRateLimitError: onAttemptError,
        ProviderTimeoutError: onAttemptError,
        ValidationError: onAttemptError,
      })
    );
    const parsed = text === null ? Option.none() : decodeModelJson(materialResponseSchema, text);
    if (Option.isSome(parsed)) {
      const material: StudyLessonMaterial = {
        excerpts: toMaterialExcerpts(input.excerpts),
        generatedAt: new Date().toISOString(),
        sections: parsed.value.sections.map(({ body, heading }) => ({ body, heading })),
        source: textbookSourceTitle(),
      };
      return { material, status: "ok" as const };
    }
  }
  return { material: null, status: "failed" as const };
});

const enrichStudyLesson = Effect.fn("study.enrichment")(function* (input: EnrichStudyLessonInput) {
  const config = yield* resolveStudyReasoningConfig(input.profileId);
  if (!config) {
    return { status: "missing_provider" as const };
  }
  const provider = yield* ProviderService;
  const textbookQuery = [input.node.title, input.node.objective, input.node.whatText]
    .filter((part): part is string => Boolean(part))
    .join(" ")
    .slice(0, 300);
  const [completion, excerpts] = yield* Effect.all(
    [
      provider
        .createChatCompletion(
          config,
          [
            { role: "system", content: ENRICHMENT_SYSTEM_PROMPT },
            {
              role: "user",
              content: JSON.stringify({
                goal: { title: input.goalTitle, desiredOutcome: input.desiredOutcome },
                lesson: {
                  title: input.node.title,
                  objective: input.node.objective,
                  currentWhat: input.node.whatText,
                  currentHow: input.node.howText,
                  paper: input.node.paper,
                  syllabusRefs: input.node.syllabusRefs,
                  estimatedMinutes: input.node.estimatedMinutes,
                  currentChecks: input.node.checkSpecs.map(({ kind, prompt }) => ({ kind, prompt })),
                },
              }),
            },
          ],
          { maxTokens: 3000, temperature: 0.2 }
        )
        .pipe(
          Effect.map((text) => ({ ok: true as const, text })),
          Effect.catchTags({
            ProviderError: (error) => Effect.succeed({ ok: false as const, message: errorMessage(error) }),
            ProviderRateLimitError: (error) => Effect.succeed({ ok: false as const, message: errorMessage(error) }),
            ProviderTimeoutError: (error) => Effect.succeed({ ok: false as const, message: errorMessage(error) }),
            ValidationError: (error) => Effect.succeed({ ok: false as const, message: errorMessage(error) }),
          })
        ),
      retrieveTextbookExcerpts({
        profileId: input.profileId,
        query: textbookQuery,
        topicIds: input.node.syllabusRefs,
      }).pipe(
        Effect.catchTags({
          ConflictError: (error) => Effect.logWarning("Failed to retrieve textbook excerpts", error).pipe(Effect.as([] as RetrievedExcerpt[])),
          DbError: (error) => Effect.logWarning("Failed to retrieve textbook excerpts", error).pipe(Effect.as([] as RetrievedExcerpt[])),
        })
      ),
    ],
    { concurrency: 2 }
  );
  if (!completion.ok) {
    return { status: "provider_error" as const, message: completion.message };
  }
  const parsed = decodeModelJson(enrichmentResponseSchema, completion.text);
  if (Option.isNone(parsed)) {
    return { status: "provider_error" as const, message: "Invalid enrichment response" };
  }
  const { checkSpecs, howText, objective, resources, whatText } = parsed.value;
  const { material, status: materialStatus } = yield* generateMaterial({
    config,
    excerpts,
    lessonTitle: input.node.title,
    objective,
  });
  return {
    status: "ok" as const,
    enrichment: {
      checkSpecs: checkSpecs.map((check, index) => ({
        answerKey: check.answerKey,
        id: `${input.node.id}.enriched.${index + 1}`,
        kind: check.kind,
        prompt: check.prompt,
        rubric: check.rubric,
      })),
      enrichedAt: new Date().toISOString(),
      howText,
      material,
      objective,
      resources: [...resources],
      source: "llm" as const,
      whatText,
    },
    materialStatus,
  };
});

export type { EnrichStudyLessonInput, EnrichStudyLessonResult };
export { enrichStudyLesson };
