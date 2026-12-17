import { Effect, Option, Schema } from "effect";

import { decodeModelJson } from "../digest/llm-json";
import { ProviderService } from "../providers/ProviderService";
import { resolveStudyReasoningConfig } from "./reasoning-config";

interface StudyCheckToGrade {
  answer: string;
  id: string;
  prompt: string;
  rubric: string | null;
}
interface StudyGrade {
  feedback: string;
  missingPoints: string[];
  passed: boolean;
  promptId: string;
  score: number;
}
interface StudyGradeResult {
  gradedBy: "deterministic" | "llm";
  grades: StudyGrade[];
}

const PASS_THRESHOLD = 0.6;
const gradeResponseSchema = Schema.Struct({
  grades: Schema.Array(
    Schema.Struct({
      feedback: Schema.String.check(Schema.isMaxLength(8000)),
      missingPoints: Schema.Array(Schema.String.check(Schema.isMaxLength(500)))
        .check(Schema.isMaxLength(16))
        .pipe(Schema.withDecodingDefault(Effect.succeed([]))),
      promptId: Schema.NonEmptyString,
      score: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0), Schema.isLessThanOrEqualTo(1)),
    })
  ),
});
const GRADING_SYSTEM_PROMPT = `You are grading a study check for the Chinese 系统架构设计师 exam.

Grade each answer from 0 to 1 against the lesson objective and the question.
- 0.8-1.0: accurate, specific, and explains trade-offs or a concrete example.
- 0.6-0.79: basically correct, but misses an important detail.
- 0.3-0.59: partial understanding with a clear gap.
- 0.0-0.29: wrong, empty, or only repeats the question.

Be strict but fair. A learner at 0.6+ should be able to explain or apply the idea without notes.
Keep "feedback" to at most 120 characters and each missing point to at most 40 characters.

Return JSON only, with no markdown fences or extra prose:
{"grades":[{"promptId":"...","score":0.0,"feedback":"...","missingPoints":["..."]}]}`;

const fallbackGrade = (check: StudyCheckToGrade): StudyGrade => {
  const length = check.answer.trim().length;
  const score = length === 0 ? 0 : length < 20 ? 0.25 : length < 80 ? 0.5 : 0.7;
  return {
    feedback: "评分模型暂不可用，已按答案完整度兜底。请把这题当作未完全掌握，稍后重试或重学。",
    missingPoints: [],
    passed: score >= PASS_THRESHOLD,
    promptId: check.id,
    score,
  };
};
const fallbackResult = (checks: StudyCheckToGrade[]): StudyGradeResult => ({
  grades: checks.map(fallbackGrade),
  gradedBy: "deterministic",
});

const gradeStudyChecks = Effect.fn("study.grading")(function* (input: {
  checks: StudyCheckToGrade[];
  lessonTitle: string;
  objective: string;
  profileId: string;
}) {
  if (input.checks.length === 0) {
    return { grades: [], gradedBy: "deterministic" as const };
  }
  const config = yield* resolveStudyReasoningConfig(input.profileId);
  if (!config) {
    return fallbackResult(input.checks);
  }
  const provider = yield* ProviderService;
  const onProviderError = (error: unknown) => Effect.logWarning("Study grading provider failed; using deterministic fallback", error).pipe(Effect.as(null));
  const text = yield* provider
    .createChatCompletion(
      config,
      [
        { role: "system", content: GRADING_SYSTEM_PROMPT },
        {
          role: "user",
          content: JSON.stringify({
            lesson: { title: input.lessonTitle, objective: input.objective },
            checks: input.checks.map((check) => ({
              promptId: check.id,
              question: check.prompt,
              rubric: check.rubric,
              answer: check.answer,
            })),
          }),
        },
      ],
      { maxTokens: 2500, temperature: 0 }
    )
    .pipe(
      Effect.catchTags({
        ProviderError: onProviderError,
        ProviderRateLimitError: onProviderError,
        ProviderTimeoutError: onProviderError,
        ValidationError: onProviderError,
      })
    );
  const parsed = text === null ? Option.none() : decodeModelJson(gradeResponseSchema, text);
  if (Option.isNone(parsed)) {
    return fallbackResult(input.checks);
  }
  const byPrompt = new Map(parsed.value.grades.map((grade) => [grade.promptId, grade]));
  return {
    grades: input.checks.map((check) => {
      const grade = byPrompt.get(check.id);
      return grade
        ? {
            feedback: grade.feedback,
            missingPoints: [...grade.missingPoints],
            passed: grade.score >= PASS_THRESHOLD,
            promptId: check.id,
            score: grade.score,
          }
        : fallbackGrade(check);
    }),
    gradedBy: "llm" as const,
  };
});

export type { StudyCheckToGrade, StudyGrade, StudyGradeResult };
export { gradeStudyChecks, PASS_THRESHOLD };
