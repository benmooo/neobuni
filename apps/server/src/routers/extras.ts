import { createHash } from "node:crypto";
import { configRouter } from "@neobuni/api/routers/config";
import { goalsRouter } from "@neobuni/api/routers/goals";
import { knowledgeRouter } from "@neobuni/api/routers/knowledge";
import { memoriesRouter } from "@neobuni/api/routers/memories";
import { schedulesRouter } from "@neobuni/api/routers/schedules";
import { forbidden, notFound, procedure, procedureWithInput, requireOwned, routesFor, unprocessable } from "@neobuni/api/routers/shared";
import {
  actionRunCreateSchema,
  discordMessagingConfigInputSchema,
  feishuConfigInputSchema,
  knowledgeDocumentCreateSchema,
  memoryDigestSchema,
  memorySearchSchema,
  nextActionEvaluationCreateSchema,
  providerModelListInputSchema,
  qqConfigInputSchema,
  scheduleCreateSchema,
  scheduleUpdateSchema,
  telegramChannelTargetSchema,
  telegramDraftCreateSchema,
  telegramMessagingConfigInputSchema,
  ValidationError,
} from "@neobuni/contracts";
import { buildNextActionCandidates, isActionAuthorizedForExecution, isProposalInputBoundToCandidate, selectHeuristicNextAction } from "@neobuni/core";
import {
  appendEvent,
  clearMemoryEmbeddings,
  createActionProposal,
  createActionRun,
  createSchedule,
  getActionAuthorization,
  getActionProposal,
  getActionRunByProposal,
  getConversation,
  getDecisionTrace,
  getGoal,
  getMemoryEmbeddingProviderConfig,
  getMemoryReasoningProviderConfig,
  getProviderConfig,
  getSchedule,
  listCommitments,
  listDecisionTracesByGoal,
  listGoals,
  listMemories,
  recordDecisionTrace,
  updateSchedule,
} from "@neobuni/db";
import { type HTTPMethod, type HTTPPath, ORPCError, type Route } from "@orpc/server";
import { Effect, Schema } from "effect";

import { recordNextActionEvaluation } from "../decision/next-action-evaluation-service";
import { runManualDigest } from "../digest/digest-pipeline";
import { toOpenAICompatibleConfig } from "../digest/memory-provider-config";
import { DiscordService } from "../integrations/discord";
import { FeishuService } from "../integrations/feishu";
import { QqService } from "../integrations/qq";
import { TelegramService } from "../integrations/telegram";
import { ingestKnowledgeDocument } from "../memory/knowledge-ingest-service";
import { syncMemoryEmbedding } from "../memory/memory-write-side-effects";
import { recallMemories } from "../memory/temporal-memory-store";
import { ProviderService } from "../providers/ProviderService";
import { runRuntimeProviderSelfChecks } from "../runtime/provider-self-check";
import { planScheduleCreateInput, planScheduleUpdateInput, SchedulePlanError } from "../schedules/plan-schedule";

const route =
  (tag: string) =>
  (parts: TemplateStringsArray, ...values: readonly string[]): Route => {
    const spec = parts.reduce((text, part, index) => text + part + (values[index] ?? ""), "");
    const [method, path, summary, description] = spec.split("|");
    return routesFor([tag])(method as HTTPMethod, path as HTTPPath, summary!, description!);
  };
const sched = route("Schedules");
const know = route("Knowledge");
const mem = route("Memories");
const cfg = route("Config");
const nowR = route("Now");
const goalR = route("Goals");
const tg = route("Telegram");
const runs = route("Action Runs");
const meta = (parts: TemplateStringsArray) => parts[0]!.split("|") as [string, string, string];

const cloneInput = <T>(value: T): T => structuredClone(value);
const badRequest = (message: string) => Effect.fail(new ORPCError("BAD_REQUEST", { message }));
const failNotFound = (resource: string, identifier: string, message: string) => Effect.fail(notFound(resource, identifier, message));

const scheduleUpdateInput = Schema.Struct({
  ...scheduleUpdateSchema.fields,
  scheduleId: Schema.NonEmptyString,
});
const actionRunCreateInput = Schema.Struct({
  ...actionRunCreateSchema.fields,
  proposalId: Schema.NonEmptyString,
});

const planOrFail = <A>(plan: () => A) =>
  Effect.try({
    try: plan,
    catch: (error) =>
      new ValidationError({
        message: error instanceof SchedulePlanError || error instanceof Error ? error.message : String(error),
      }),
  });

const openConfig = toOpenAICompatibleConfig;
const embeddingConfigFor = (profileId: string) => getMemoryEmbeddingProviderConfig(profileId).pipe(Effect.map(openConfig));
const requireEmbeddingConfig = (profileId: string) =>
  embeddingConfigFor(profileId).pipe(Effect.flatMap((config) => (config ? Effect.succeed(config) : badRequest("Memory embedding provider not configured"))));
const memoryConfigs = (profileId: string) =>
  Effect.all([getMemoryEmbeddingProviderConfig(profileId), getMemoryReasoningProviderConfig(profileId)], { concurrency: "unbounded" }).pipe(
    Effect.map(([embedding, reasoning]) => ({
      embedding: openConfig(embedding),
      reasoning: openConfig(reasoning),
    }))
  );
const requireSchedule = (profileId: string, scheduleId: string) =>
  requireOwned(getSchedule(scheduleId), profileId, "schedule", scheduleId, "Schedule not found");

const createKnowledge = Effect.fnUntraced(function* (input: InputOf<typeof knowledgeDocumentCreateSchema>, profileId: string) {
  if (input.scope === "global") {
    return yield* Effect.fail(forbidden("Global knowledge ingest is not enabled for profile routes"));
  }
  const { embedding, reasoning } = yield* memoryConfigs(profileId);
  const data = yield* ingestKnowledgeDocument({
    ...input,
    sourceUri: input.sourceUri ?? null,
    profileId,
    embeddingConfig: embedding,
    reasoningConfig: reasoning,
  });
  yield* appendEvent(profileId, "knowledge.ingested", {
    ...data,
    scope: input.scope,
    sourceType: input.sourceType,
  });
  return data;
});

const digestConversation = (conversationId: string, profileId: string) =>
  Effect.gen(function* () {
    yield* requireOwned(getConversation(conversationId), profileId, "conversation", conversationId, "Conversation not found");
    const { embedding, reasoning } = yield* memoryConfigs(profileId);
    if (!(embedding && reasoning)) {
      return yield* badRequest("Memory embedding and reasoning providers must be configured");
    }
    const data = yield* runManualDigest(profileId, conversationId, reasoning, embedding);
    yield* appendEvent(profileId, "memory.digest", { conversationId, ...data });
    return data;
  });

const reindexMemories = (profileId: string) =>
  Effect.gen(function* () {
    const embeddingConfig = yield* requireEmbeddingConfig(profileId);
    const memories = yield* listMemories(profileId);
    yield* clearMemoryEmbeddings;
    const outcomes = yield* Effect.forEach(
      memories,
      (memory) =>
        syncMemoryEmbedding({
          embeddingConfig,
          memoryId: memory.id,
          content: memory.content,
          status: memory.status,
        }).pipe(
          Effect.as(memory.status === "active" ? "reindexed" : "skipped"),
          Effect.catchTags({
            ConflictError: (error) => Effect.logWarning(`Failed to reindex memory ${memory.id}:`, error).pipe(Effect.as("failed")),
            DbError: (error) => Effect.logWarning(`Failed to reindex memory ${memory.id}:`, error).pipe(Effect.as("failed")),
            ProviderError: (error) => Effect.logWarning(`Failed to reindex memory ${memory.id}:`, error).pipe(Effect.as("failed")),
            ProviderRateLimitError: (error) => Effect.logWarning(`Failed to reindex memory ${memory.id}:`, error).pipe(Effect.as("failed")),
            ProviderTimeoutError: (error) => Effect.logWarning(`Failed to reindex memory ${memory.id}:`, error).pipe(Effect.as("failed")),
            ValidationError: (error) => Effect.logWarning(`Failed to reindex memory ${memory.id}:`, error).pipe(Effect.as("failed")),
          })
        ),
      { concurrency: 1 }
    );
    const data = {
      total: memories.length,
      reindexed: outcomes.filter((item) => item === "reindexed").length,
      failed: outcomes.filter((item) => item === "failed").length,
    };
    yield* appendEvent(profileId, "memory.reindex", data);
    return data;
  });

const providerChecks = (profileId: string) =>
  Effect.all([getProviderConfig(profileId), getMemoryEmbeddingProviderConfig(profileId), getMemoryReasoningProviderConfig(profileId)], {
    concurrency: "unbounded",
  }).pipe(
    Effect.flatMap(([chatConfig, memoryEmbeddingConfig, memoryReasoningConfig]) =>
      runRuntimeProviderSelfChecks({
        chatConfig,
        memoryEmbeddingConfig,
        memoryReasoningConfig,
      })
    )
  );

const loadNow = (profileId: string) =>
  Effect.gen(function* () {
    const [activeGoals, commitments] = yield* Effect.all([listGoals(profileId, "active"), listCommitments(profileId)], { concurrency: "unbounded" });
    const openCommitments = commitments.filter((item) => item.status === "open" || item.status === "blocked");
    const recentDecisions = (yield* Effect.all(
      activeGoals.map((goal) => listDecisionTracesByGoal(profileId, goal.id)),
      { concurrency: "unbounded" }
    ))
      .flat()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 20);
    const nextReviewAt =
      activeGoals
        .map((goal) => goal.nextReviewAt)
        .filter((value): value is string => value !== null)
        .sort()[0] ?? null;
    const candidates = buildNextActionCandidates({
      goals: activeGoals,
      commitments: openCommitments,
    });
    const decision = recentDecisions.find((item) => item.kind === "next_action" && item.route === "suggest");
    const latestTrace = decision ? yield* getDecisionTrace(decision.id) : null;
    return {
      activeGoals,
      openCommitments,
      recentDecisions,
      nextReviewAt,
      suggestedAction: (latestTrace ? selectHeuristicNextAction(latestTrace.candidates) : null) ?? selectHeuristicNextAction(candidates),
      suggestedDecisionId: latestTrace?.decision.id ?? null,
    };
  });

const evaluateNextAction = (input: InputOf<typeof nextActionEvaluationCreateSchema>, profileId: string) =>
  Effect.gen(function* () {
    const [activeGoals, commitments] = yield* Effect.all([listGoals(profileId, "active"), listCommitments(profileId)], { concurrency: "unbounded" });
    if (input.goalId && !activeGoals.some((goal) => goal.id === input.goalId)) {
      return yield* failNotFound("goal", input.goalId, "Active goal not found");
    }
    const data = yield* recordNextActionEvaluation({
      profileId,
      goals: activeGoals,
      commitments,
      goalId: input.goalId,
      trigger: "explicit_now_evaluation",
    });
    yield* appendEvent(profileId, "goal.next_action_evaluated", {
      decisionId: data.decision.id,
      goalId: input.goalId ?? null,
    });
    return data;
  });

const listTelegramTargets = (profileId: string) =>
  Effect.gen(function* () {
    const telegram = yield* TelegramService;
    const config = yield* telegram.getEffectiveConfig(profileId);
    if (!config.enabled) {
      return [];
    }
    const targets = config.targets
      .filter((item) => item.enabled && item.targetType === "channel")
      .map((item) => ({
        alias: item.alias,
        label: item.label.trim() || item.alias,
      }));
    return yield* Schema.decodeUnknownEffect(Schema.Array(telegramChannelTargetSchema))(targets).pipe(
      Effect.mapError((error) => new ValidationError({ message: error.message }))
    );
  });

const createTelegramDraft = (input: InputOf<typeof telegramDraftCreateSchema>, profileId: string) =>
  Effect.gen(function* () {
    if (input.goalId) {
      yield* requireOwned(getGoal(input.goalId), profileId, "goal", input.goalId, "Goal not found");
    }
    const targetAlias = input.targetAlias ?? null;
    const targetId = input.targetId ?? null;
    const telegram = yield* TelegramService;
    const config = yield* telegram.getEffectiveConfig(profileId);
    const target = targetAlias ? config.targets.find((item) => item.alias === targetAlias && item.enabled && item.targetType === "channel") : null;
    if (!(config.enabled && target && targetAlias) || targetId !== null) {
      return yield* unprocessable("A configured enabled Telegram channel target alias is required");
    }
    const candidateId = `telegram:${targetAlias}`;
    const title = input.title ?? "发送 Telegram 草稿";
    const stateFingerprint = createHash("sha256")
      .update(
        JSON.stringify({
          operation: "telegram_message_send",
          targetAlias,
          targetId,
          text: input.text,
        })
      )
      .digest("hex")
      .slice(0, 32);
    const decision = yield* recordDecisionTrace({
      decision: {
        profileId,
        goalId: input.goalId ?? null,
        kind: "planning_escalation",
        trigger: "user_created_telegram_draft",
        stateFingerprint,
        route: "request_confirmation",
        policyResult: {
          permitted: true,
          route: "request_confirmation",
          reasons: ["telegram_every_send_requires_confirmation"],
          policyVersion: "telegram-confirmation-v1",
        },
      },
      candidates: [
        {
          id: candidateId,
          kind: "telegram_message",
          title,
          rationale: "用户创建的外部消息草稿，发送前需要明确确认。",
          reversibility: "irreversible",
          authority: "confirmation",
          eligible: true,
        },
      ],
    });
    const proposal = yield* createActionProposal({
      profileId,
      goalId: input.goalId ?? null,
      decisionId: decision.id,
      candidateId,
      kind: "telegram_message",
      title,
      expectedOutcome: input.expectedOutcome,
      reversibility: "irreversible",
      requiredAuthority: "confirmation",
      input: {
        operation: "telegram_message_send",
        targetAlias,
        targetId,
        text: input.text,
      },
      status: "proposed",
    });
    yield* appendEvent(profileId, "telegram_draft.created", {
      decisionId: decision.id,
      proposalId: proposal.id,
      goalId: input.goalId ?? null,
      targetAlias,
      targetId,
    });
    return { decision, proposal };
  });

const queueActionRun = (proposalId: string, payload: InputOf<typeof actionRunCreateSchema>, profileId: string) =>
  Effect.gen(function* () {
    const [proposal, authorization, existing] = yield* Effect.all(
      [getActionProposal(proposalId), getActionAuthorization(payload.authorizationId), getActionRunByProposal(proposalId)],
      { concurrency: "unbounded" }
    );
    if (!proposal || proposal.profileId !== profileId) {
      return yield* failNotFound("action_proposal", proposalId, "Proposal not found");
    }
    if (existing) {
      return yield* Effect.fail(
        new ORPCError("CONFLICT", {
          message: "An action run already exists for this proposal",
          data: existing,
        })
      );
    }
    if (
      !(
        authorization &&
        isActionAuthorizedForExecution({
          authorization,
          proposal,
          action: payload.input,
          nowIso: new Date().toISOString(),
        })
      )
    ) {
      return yield* unprocessable("An active execution authorization is required");
    }
    if (!isProposalInputBoundToCandidate({ proposal, action: payload.input })) {
      return yield* unprocessable("Action input must be bound to the original candidate");
    }
    const actionRun = yield* createActionRun({
      profileId,
      proposalId,
      authorizationId: authorization.id,
      input: payload.input,
    });
    yield* appendEvent(profileId, "action_run.queued", {
      actionRunId: actionRun.id,
      proposalId,
      authorizationId: authorization.id,
    });
    return actionRun;
  });

type InputOf<S extends Schema.Top> = S["Type"];

const messagingConfig = <S extends Schema.Top, A, E, R, B, E2, R2>(
  schema: S,
  metadata: [label: string, getDescription: string, putDescription: string],
  handlers: {
    readonly get: (profileId: string) => Effect.Effect<A, E, R>;
    readonly put: (profileId: string, input: InputOf<S>) => Effect.Effect<B, E2, R2>;
  }
) => {
  const [label, getDescription, putDescription] = metadata;
  const platform = label.toLowerCase();
  return {
    get: procedure(`config.messaging.${platform}.get`, cfg`GET|/config/messaging/${platform}|Get the ${label} messaging config|${getDescription}`, (context) =>
      handlers.get(context.profileId)
    ),
    put: procedureWithInput(
      `config.messaging.${platform}.put`,
      cfg`PUT|/config/messaging/${platform}|Replace the ${label} messaging config|${putDescription}`,
      schema,
      (input, context) => handlers.put(context.profileId, cloneInput(input))
    ),
  };
};

export const extrasRouter = {
  schedules: {
    ...schedulesRouter,

    create: procedureWithInput(
      "schedules.create",
      sched`POST|/schedules|Create a schedule|Validate and create a one-off or cron schedule, then record a creation event.`,
      scheduleCreateSchema,
      (input, context) =>
        Effect.gen(function* () {
          const planned = yield* planOrFail(() =>
            planScheduleCreateInput({
              schedule: cloneInput(input),
              referenceNow: new Date().toISOString(),
            })
          );
          const schedule = yield* createSchedule(context.profileId, planned);
          yield* appendEvent(context.profileId, "schedule.created", {
            scheduleId: schedule.id,
            type: schedule.type,
          });
          return schedule;
        })
    ),

    update: procedureWithInput(
      "schedules.update",
      sched`PATCH|/schedules/{scheduleId}|Update a schedule|Re-plan and patch a schedule's trigger, content, or status, then record an update event.`,
      scheduleUpdateInput,
      ({ scheduleId, ...update }, context) =>
        Effect.gen(function* () {
          const existing = yield* requireSchedule(context.profileId, scheduleId);
          const planned = yield* planOrFail(() =>
            planScheduleUpdateInput({
              current: existing,
              update: cloneInput(update),
              referenceNow: new Date().toISOString(),
            })
          );
          const schedule = yield* updateSchedule(scheduleId, planned);
          if (!schedule) {
            return yield* failNotFound("schedule", scheduleId, "Schedule not found");
          }
          yield* appendEvent(context.profileId, "schedule.updated", {
            scheduleId,
          });
          return schedule;
        })
    ),
  },

  knowledge: {
    ...knowledgeRouter,

    create: procedureWithInput(
      "knowledge.create",
      know`POST|/knowledge|Ingest a knowledge document|Chunk, embed, and extract facts from a profile-scoped knowledge document, then record an ingest event.`,
      knowledgeDocumentCreateSchema,
      (input, context) => createKnowledge(input, context.profileId)
    ),
  },

  memories: {
    ...memoriesRouter,

    search: procedureWithInput(
      "memories.search",
      mem`POST|/memories/search|Search memories|Run a hybrid keyword and embedding recall over stored memories. Requires a configured memory embedding provider.`,
      memorySearchSchema,
      (input, context) =>
        requireEmbeddingConfig(context.profileId).pipe(
          Effect.flatMap((embeddingConfig) =>
            recallMemories({
              profileId: context.profileId,
              query: input.query,
              queryKeywords: [...input.keywords],
              embeddingConfig,
              limit: input.limit,
            })
          )
        )
    ),

    digest: procedureWithInput(
      "memories.digest",
      mem`POST|/memories/digest|Digest a conversation into memories|Run the memory digest pipeline over one conversation and persist the extracted memories.`,
      memoryDigestSchema,
      (input, context) => digestConversation(input.conversationId, context.profileId)
    ),

    reindex: procedure(
      "memories.reindex",
      mem`POST|/memories/reindex|Reindex memory embeddings|Clear and rebuild every memory embedding for the current profile, reporting reindexed and failed counts.`,
      (context) => reindexMemories(context.profileId)
    ),
  },

  config: {
    ...configRouter,

    providerChecks: procedure(
      "config.providerChecks",
      cfg`GET|/config/provider-checks|Run provider self-checks|Probe the configured chat, memory embedding, and memory reasoning providers and report a pass, fail, or skip status per slot.`,
      (context) => providerChecks(context.profileId)
    ),

    providerModels: procedureWithInput(
      "config.providerModels",
      cfg`GET|/config/provider/models|List provider models|Return the model catalogue of a vendor for the provider picker. Only OpenCode publishes one; other vendors return an empty list.`,
      providerModelListInputSchema,
      (input) =>
        input.provider === "opencode"
          ? Effect.flatMap(ProviderService, (providers) => providers.listOpenCodeModels({ baseUrl: input.baseUrl }).pipe(Effect.map((models) => ({ models }))))
          : Effect.succeed({ models: [] })
    ),

    messaging: {
      discord: messagingConfig(
        discordMessagingConfigInputSchema,
        meta`Discord|Return the effective Discord bot configuration, falling back to environment defaults when the database has none.|Upsert the Discord bot credentials, signature keys, and channel targets for the current profile.`,
        {
          get: (profileId) => Effect.flatMap(DiscordService, (service) => service.getEffectiveConfig(profileId)),
          put: (profileId, input) => Effect.flatMap(DiscordService, (service) => service.saveConfig(profileId, input)),
        }
      ),
      telegram: messagingConfig(
        telegramMessagingConfigInputSchema,
        meta`Telegram|Return the effective Telegram bot configuration, falling back to environment defaults when the database has none.|Upsert the Telegram bot credentials, webhook secret, and channel targets for the current profile.`,
        {
          get: (profileId) => Effect.flatMap(TelegramService, (service) => service.getEffectiveConfig(profileId)),
          put: (profileId, input) => Effect.flatMap(TelegramService, (service) => service.saveConfig(profileId, input)),
        }
      ),
      feishu: messagingConfig(
        feishuConfigInputSchema,
        meta`Feishu|Return the effective Feishu app configuration, falling back to environment defaults when the database has none.|Upsert the Feishu app id, secret, base URL, and delivery targets for the current profile.`,
        {
          get: (profileId) => Effect.flatMap(FeishuService, (service) => service.getEffectiveConfig(profileId)),
          put: (profileId, input) => Effect.flatMap(FeishuService, (service) => service.saveConfig(profileId, input)),
        }
      ),
      qq: messagingConfig(
        qqConfigInputSchema,
        meta`QQ|Return the effective QQ bot configuration, falling back to environment defaults when the database has none.|Upsert the QQ bot credentials, base URL, and delivery targets for the current profile.`,
        {
          get: (profileId) => Effect.flatMap(QqService, (service) => service.getEffectiveConfig(profileId)),
          put: (profileId, input) => Effect.flatMap(QqService, (service) => service.saveConfig(profileId, input)),
        }
      ),
    },
  },

  goals: {
    ...goalsRouter,

    now: procedure(
      "goals.now",
      nowR`GET|/now|Get the Now snapshot|Return active goals, open commitments, recent decisions, the next review date, and the suggested next action for the Now view.`,
      (context) => loadNow(context.profileId)
    ),

    nextActionEvaluations: procedureWithInput(
      "goals.nextActionEvaluations",
      goalR`POST|/goals/next-action-evaluations|Evaluate the next action|Recompute next-action candidates across active goals, optionally scoped to one goal, and record the resulting decision.`,
      nextActionEvaluationCreateSchema,
      (input, context) => evaluateNextAction(input, context.profileId)
    ),

    telegramTargets: procedure(
      "goals.telegramTargets",
      tg`GET|/telegram/targets|List Telegram delivery targets|Return the enabled Telegram channel targets, as aliases and labels, available for drafts.`,
      (context) => listTelegramTargets(context.profileId)
    ),

    telegramDrafts: procedureWithInput(
      "goals.telegramDrafts",
      tg`POST|/telegram/drafts|Create a Telegram message draft|Create a confirmation-gated Telegram message draft for a channel alias, optionally bound to a goal, and return the decision plus proposal.`,
      telegramDraftCreateSchema,
      (input, context) => createTelegramDraft(input, context.profileId)
    ),

    actionProposals: {
      ...goalsRouter.actionProposals,

      createRun: procedureWithInput(
        "goals.actionProposals.createRun",
        runs`POST|/action-proposals/{proposalId}/runs|Queue an action run|Queue an action run for an authorized proposal, rejecting unauthorized or unbound input.`,
        actionRunCreateInput,
        ({ proposalId, ...payload }, context) => queueActionRun(proposalId, payload, context.profileId)
      ),
    },
  },
};
