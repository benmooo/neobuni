import type { Goal, StudyCheck, StudyGoalConfig, StudyMastery, StudyPlanNode, StudyPlanView, StudyProgress, StudySession } from "@neobuni/contracts";
import { computeStudyProgress, localDateInTimeZone, localDateTimeInTimeZone, selectNextStudySession } from "@neobuni/core";
import { getLatestStudyPlan, getStudyGoalConfig, listGoals, listStudyChecks, listStudyMastery, listStudySessions } from "@neobuni/db";
import { Effect } from "effect";

interface StudySnapshot {
  checks: StudyCheck[];
  config: StudyGoalConfig;
  goal: Goal;
  localDate: string;
  mastery: StudyMastery[];
  node: StudyPlanNode | null;
  nowLocalDateTime: string;
  plan: StudyPlanView;
  progress: StudyProgress;
  session: StudySession | null;
  sessions: StudySession[];
}

const loadStudySnapshot = Effect.fn("study.loadSnapshot")(function* (input: { now?: Date; profileId: string }) {
  const goals = yield* listGoals(input.profileId, "active");
  for (const goal of goals) {
    const [config, plan] = yield* Effect.all([getStudyGoalConfig(goal.id), getLatestStudyPlan({ goalId: goal.id, status: "active" })], {
      concurrency: "unbounded",
    });
    if (!(config && plan)) {
      continue;
    }
    const [allSessions, mastery, checks] = yield* Effect.all([listStudySessions(goal.id), listStudyMastery(goal.id), listStudyChecks(goal.id)], {
      concurrency: "unbounded",
    });
    const nodeIds = new Set(plan.nodes.map((node) => node.id));
    const sessions = allSessions.filter((session) => nodeIds.has(session.planNodeId));
    const now = input.now ?? new Date();
    const nowLocalDateTime = localDateTimeInTimeZone(now, config.timezone);
    const progress = computeStudyProgress({
      checks,
      goalId: goal.id,
      mastery,
      nodes: plan.nodes,
      now: now.toISOString(),
      nowLocalDateTime,
      reviewRatio: config.planStyle.reviewRatio,
      sessions,
      targetAt: config.targetAt,
    });
    const session = selectNextStudySession({ nowLocalDateTime, sessions });
    return {
      checks,
      config,
      goal,
      localDate: localDateInTimeZone(now, config.timezone),
      mastery,
      node: session ? (plan.nodes.find((item) => item.id === session.planNodeId) ?? null) : null,
      nowLocalDateTime,
      plan,
      progress,
      session,
      sessions,
    };
  }
  return null;
});

export type { StudySnapshot };
export { loadStudySnapshot };
