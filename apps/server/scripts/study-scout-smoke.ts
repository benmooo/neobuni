import { localDateInTimeZone } from "@neobuni/core";
import { Database, fromPromise, getGoal, getStudyGoalConfig } from "@neobuni/db";
import { Effect, Layer, ManagedRuntime, Schema } from "effect";

import { HttpClient } from "../src/effect/http";
import { WebSearchService } from "../src/integrations/web/provider";
import { ProviderService } from "../src/providers/ProviderService";
import { previewStudyScout } from "../src/study/scout-service";

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";

if (databaseUrl.length === 0) {
  throw new Error("DATABASE_URL is required (e.g. file:../../.data/local.db).");
}

class StudyScoutSmokeError extends Schema.TaggedError<StudyScoutSmokeError>()("StudyScoutSmokeError", {
  operation: Schema.String,
  message: Schema.String,
}) {}

const main = Effect.gen(function* () {
  const database = yield* Database;
  const newestStudyGoalId = yield* fromPromise("newestStudyGoalId", async () => {
    const result = await database.client.execute(`
    SELECT goals.id FROM goals
    INNER JOIN study_goal_configs ON study_goal_configs.goal_id = goals.id
    ORDER BY goals.updated_at DESC
    LIMIT 1
  `);
    const id = result.rows[0]?.id;
    return typeof id === "string" ? id : null;
  });
  const goalId = process.env.GOAL_ID?.trim() || newestStudyGoalId;
  if (!goalId) {
    return yield* Effect.fail(new StudyScoutSmokeError({ operation: "resolveGoal", message: "No goal with a study configuration was found." }));
  }

  const [goal, config] = yield* Effect.all([getGoal(goalId), getStudyGoalConfig(goalId)], { concurrency: "unbounded" });
  if (!(goal && config)) {
    return yield* Effect.fail(new StudyScoutSmokeError({ operation: "resolveGoal", message: `Goal ${goalId} has no study configuration.` }));
  }

  const startedAt = Date.now();
  const result = yield* previewStudyScout({
    goalId: goal.id,
    localDate: localDateInTimeZone(new Date(), config.timezone),
    profileId: goal.profileId,
  });

  console.log(
    JSON.stringify(
      {
        available: result.available,
        candidateCount: result.candidateCount,
        elapsedMs: Date.now() - startedAt,
        errors: result.errors,
        goalId: goal.id,
        localDate: result.localDate,
        picks: result.picks.map((pick) => ({
          kind: pick.kind,
          title: pick.title,
          url: pick.url,
        })),
        queryCount: result.queryCount,
        reason: result.reason,
      },
      null,
      2
    )
  );

  if (!(result.available && result.picks.length > 0)) {
    process.exitCode = 1;
  }
});

const infra = Layer.merge(
  Database.layerFromConfig({
    authToken: process.env.DATABASE_AUTH_TOKEN,
    url: databaseUrl,
  }),
  HttpClient.layer
);
const runtime = ManagedRuntime.make(Layer.mergeAll(infra, ProviderService.layer.pipe(Layer.provide(infra)), WebSearchService.layer.pipe(Layer.provide(infra))));

try {
  await runtime.runPromise(main);
} finally {
  await runtime.dispose();
}
