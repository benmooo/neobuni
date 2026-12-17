import { expect, layer } from "@effect/vitest";
import { HttpStatusError } from "@neobuni/contracts";
import { upsertProviderConfig } from "@neobuni/db";
import { resetTables, seedTestProfile, testDatabaseLayer } from "@neobuni/db/testing/test-database";
import { Effect } from "effect";

import { ProviderService } from "../providers/ProviderService";
import { gradeStudyChecks } from "./grading-service";

const jsonResponse = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
    status: 200,
  });

const checks = [
  { answer: "short", id: "check-1", prompt: "Recall", rubric: null },
  {
    answer: "A long enough answer that explains the trade-off and gives a concrete example.",
    id: "check-2",
    prompt: "Apply",
    rubric: null,
  },
];

const seedProvider = (enabled = true) =>
  Effect.gen(function* () {
    yield* resetTables("provider_configs", "profiles", "`user`");
    yield* seedTestProfile();
    if (enabled) {
      yield* upsertProviderConfig("profile-1", "memory_reasoning", {
        apiKey: "test-key",
        baseUrl: "https://example.com/v1",
        enabled: true,
        metadata: {},
        model: "test-model",
        protocol: "openai",
        provider: "openai",
      });
    }
  });

const runGrading = (request: Parameters<typeof ProviderService.layerTest>[0]["request"]) =>
  gradeStudyChecks({
    checks,
    lessonTitle: "Quality attributes",
    objective: "Explain quality attributes",
    profileId: "profile-1",
  }).pipe(Effect.provide(ProviderService.layerTest({ request })));

layer(testDatabaseLayer("study-grading"))("gradeStudyChecks", (it) => {
  it.effect("uses a deterministic fallback when the provider fails", () =>
    Effect.gen(function* () {
      yield* seedProvider();
      const result = yield* runGrading(() =>
        Effect.fail(
          new HttpStatusError({
            message: "provider down",
            operation: "createChatCompletion",
            retryable: false,
            status: 503,
          })
        )
      );
      expect(result.gradedBy).toBe("deterministic");
      expect(result.grades).toHaveLength(2);
      expect(result.grades[0]?.score).toBeLessThan(result.grades[1]?.score ?? 1);
    })
  );

  it.effect("normalizes LLM grades and fills missing items", () =>
    Effect.gen(function* () {
      yield* seedProvider();
      const result = yield* runGrading(() =>
        Effect.succeed(
          jsonResponse({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    grades: [
                      {
                        feedback: "Good",
                        missingPoints: [],
                        promptId: "check-1",
                        score: 0.8,
                      },
                    ],
                  }),
                },
              },
            ],
          })
        )
      );
      expect(result.gradedBy).toBe("llm");
      expect(result.grades[0]).toMatchObject({
        passed: true,
        promptId: "check-1",
        score: 0.8,
      });
      expect(result.grades[1]).toMatchObject({ promptId: "check-2" });
    })
  );

  it.effect("passes the configured model and lesson context to the provider", () =>
    Effect.gen(function* () {
      yield* seedProvider();
      const bodies: Record<string, unknown>[] = [];
      yield* runGrading((_input, init) => {
        bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return Effect.succeed(
          jsonResponse({
            choices: [{ message: { content: JSON.stringify({ grades: [] }) } }],
          })
        );
      });
      const body = bodies[0];
      expect(body).toMatchObject({
        max_tokens: 2500,
        model: "test-model",
        temperature: 0,
      });
      expect(body?.messages).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ role: "system" }),
          expect.objectContaining({
            content: expect.stringContaining("Quality attributes"),
            role: "user",
          }),
        ])
      );
    })
  );

  it.effect("falls back deterministically when no provider is configured", () =>
    Effect.gen(function* () {
      yield* seedProvider(false);
      const result = yield* runGrading(() => Effect.die("provider should not be called"));
      expect(result.gradedBy).toBe("deterministic");
      expect(result.grades).toHaveLength(2);
    })
  );
});
