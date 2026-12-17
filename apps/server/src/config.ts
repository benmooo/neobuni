import type { AuthConfig } from "@neobuni/auth";
import { Context, Layer } from "effect";

import { ENV } from "./env.server";

export interface ScheduleMaterializerConfig {
  readonly enabled: boolean;
  readonly limitPerProfile: number;
  readonly tickMs: number;
}

export interface TaskRunWorkerConfig {
  readonly enabled: boolean;
  readonly leaseMs: number;
  readonly limitPerProfile: number;
  readonly retryDelayMs: number;
  readonly tickMs: number;
  readonly timeoutMs: number;
}

export interface ActionRunWorkerConfig {
  readonly enabled: boolean;
  readonly leaseMs: number;
  readonly limitPerProfile: number;
  readonly tickMs: number;
}

export interface InitiativeWorkerConfig {
  readonly enabled: boolean;
  readonly minReviewIntervalMs: number;
  readonly tickMs: number;
}

export interface StudyReminderConfig {
  readonly enabled: boolean;
  readonly leadMinutes: number;
  readonly maxPerDay: number;
  readonly tickMs: number;
}

export interface StudyScoutConfig {
  readonly enabled: boolean;
  readonly minRerankScore: number;
  readonly perDay: number;
  readonly tickMs: number;
}

export interface WorkerConfigs {
  readonly actionRun: ActionRunWorkerConfig;
  readonly initiative: InitiativeWorkerConfig;
  readonly scheduleMaterializer: ScheduleMaterializerConfig;
  readonly studyReminder: StudyReminderConfig;
  readonly studyScout: StudyScoutConfig;
  readonly taskRun: TaskRunWorkerConfig;
}

export interface MemoryProviderDefaults {
  readonly embedding: {
    readonly apiKey: string;
    readonly baseUrl: string;
    readonly model: string;
    readonly provider: string;
  };
  readonly reasoning: {
    readonly apiKey: string;
    readonly baseUrl: string;
    readonly digestThreshold: number;
    readonly model: string;
    readonly provider: string;
  };
}

export interface AppConfigShape {
  readonly auth: AuthConfig;
  readonly database: {
    readonly authToken?: string;
    readonly url: string;
  };
  readonly internalApi: {
    readonly baseUrl: string;
    readonly token?: string;
  };
  readonly memoryProviders: MemoryProviderDefaults;
  readonly nodeEnv: "development" | "production" | "test";
  readonly port: number;
  readonly providerStreamIdleTimeoutMs: number;
  readonly workers: WorkerConfigs;
}

const toBoolean = (value: string | undefined, fallback: boolean): boolean => {
  if (value === undefined) {
    return fallback;
  }
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) {
    return true;
  }
  if (["0", "false", "no", "off"].includes(normalized)) {
    return false;
  }
  return fallback;
};

const toPositiveInt = (value: string | number | undefined, fallback: number, min = 1): number => {
  const parsed = value === undefined || value === "" ? Number.NaN : Number(value);
  return Number.isFinite(parsed) ? Math.max(min, Math.trunc(parsed)) : fallback;
};

const toPositiveNumber = (value: string | undefined, fallback: number, min = 0): number => {
  const parsed = value === undefined || value === "" ? Number.NaN : Number(value);
  return Number.isFinite(parsed) ? Math.max(min, parsed) : fallback;
};

const buildWorkersConfig = (env: Record<string, string | undefined> = process.env): WorkerConfigs => ({
  scheduleMaterializer: {
    enabled: toBoolean(env.NEOBUNI_SCHEDULE_MATERIALIZER_ENABLED, true),
    tickMs: toPositiveInt(env.NEOBUNI_SCHEDULE_MATERIALIZER_TICK_MS, 30_000, 1000),
    limitPerProfile: toPositiveInt(env.NEOBUNI_SCHEDULE_MATERIALIZER_LIMIT_PER_PROFILE, 20, 1),
  },
  taskRun: {
    enabled: toBoolean(env.NEOBUNI_TASK_RUN_WORKER_ENABLED, true),
    tickMs: toPositiveInt(env.NEOBUNI_TASK_RUN_WORKER_TICK_MS, 15_000, 1000),
    limitPerProfile: toPositiveInt(env.NEOBUNI_TASK_RUN_WORKER_LIMIT_PER_PROFILE, 10, 1),
    leaseMs: toPositiveInt(env.NEOBUNI_TASK_RUN_WORKER_LEASE_MS, 60_000, 5000),
    retryDelayMs: toPositiveInt(env.NEOBUNI_TASK_RUN_WORKER_RETRY_DELAY_MS, 60_000, 1000),
    timeoutMs: toPositiveInt(env.NEOBUNI_TASK_RUN_WORKER_TIMEOUT_MS, 120_000, 5000),
  },
  actionRun: {
    enabled: toBoolean(env.NEOBUNI_ACTION_RUN_WORKER_ENABLED, true),
    tickMs: toPositiveInt(env.NEOBUNI_ACTION_RUN_WORKER_TICK_MS, 10_000, 1000),
    limitPerProfile: toPositiveInt(env.NEOBUNI_ACTION_RUN_WORKER_LIMIT_PER_PROFILE, 10, 1),
    leaseMs: toPositiveInt(env.NEOBUNI_ACTION_RUN_WORKER_LEASE_MS, 30_000, 5000),
  },
  initiative: {
    enabled: toBoolean(env.NEOBUNI_GOAL_INITIATIVE_ENABLED, true),
    tickMs: toPositiveInt(env.NEOBUNI_GOAL_INITIATIVE_TICK_MS, 300_000, 10_000),
    minReviewIntervalMs: toPositiveInt(env.NEOBUNI_GOAL_INITIATIVE_MIN_REVIEW_INTERVAL_MS, 3_600_000, 60_000),
  },
  studyReminder: {
    enabled: toBoolean(env.NEOBUNI_STUDY_REMINDER_ENABLED, true),
    leadMinutes: toPositiveInt(env.NEOBUNI_STUDY_REMINDER_LEAD_MINUTES, 60, 5),
    maxPerDay: toPositiveInt(env.NEOBUNI_STUDY_REMINDER_MAX_PER_DAY, 3, 1),
    tickMs: toPositiveInt(env.NEOBUNI_STUDY_REMINDER_TICK_MS, 60_000, 10_000),
  },
  studyScout: {
    enabled: toBoolean(env.NEOBUNI_STUDY_SCOUT_ENABLED, true),
    minRerankScore: toPositiveNumber(env.NEOBUNI_STUDY_SCOUT_MIN_RERANK, 1.5, 0),
    perDay: Math.trunc(toPositiveNumber(env.NEOBUNI_STUDY_SCOUT_PER_DAY, 2, 1)),
    tickMs: toPositiveNumber(env.NEOBUNI_STUDY_SCOUT_TICK_MS, 15 * 60_000, 60_000),
  },
});

export const buildAppConfig = (env: typeof ENV = ENV, workerEnv: Record<string, string | undefined> = process.env): AppConfigShape => ({
  nodeEnv: env.NODE_ENV,
  port: env.PORT,
  database: {
    url: env.DATABASE_URL,
    authToken: process.env.DATABASE_AUTH_TOKEN ?? undefined,
  },
  auth: {
    APP_URL: env.NEOBUNI_APP_URL,
    BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: env.BETTER_AUTH_URL,
    CORS_ORIGIN: env.CORS_ORIGIN,
    RESEND_API_KEY: env.RESEND_API_KEY ?? undefined,
    RESEND_FROM_EMAIL: env.RESEND_FROM_EMAIL ?? undefined,
  },
  internalApi: {
    baseUrl: env.NEOBUNI_INTERNAL_API_BASE_URL,
    token: env.NEOBUNI_INTERNAL_API_TOKEN ?? undefined,
  },
  providerStreamIdleTimeoutMs: toPositiveInt(env.NEOBUNI_PROVIDER_STREAM_IDLE_TIMEOUT_MS, 90_000, 1000),
  memoryProviders: {
    embedding: {
      provider: env.MEMORY_EMBEDDING_PROVIDER ?? "",
      model: env.MEMORY_EMBEDDING_MODEL ?? "",
      baseUrl: env.MEMORY_EMBEDDING_BASE_URL ?? "",
      apiKey: env.MEMORY_EMBEDDING_API_KEY ?? "",
    },
    reasoning: {
      provider: env.MEMORY_REASONING_PROVIDER ?? "",
      model: env.MEMORY_REASONING_MODEL ?? "",
      baseUrl: env.MEMORY_REASONING_BASE_URL ?? "",
      apiKey: env.MEMORY_REASONING_API_KEY ?? "",
      digestThreshold: toPositiveInt(env.MEMORY_REASONING_DIGEST_THRESHOLD, 50, 0),
    },
  },
  workers: buildWorkersConfig(workerEnv),
});

export class AppConfig extends Context.Service<AppConfig, AppConfigShape>()("@neobuni/server/AppConfig") {
  static readonly layer = Layer.sync(AppConfig, () => AppConfig.of(buildAppConfig()));

  static readonly layerFrom = (config: AppConfigShape): Layer.Layer<AppConfig> => Layer.succeed(AppConfig, AppConfig.of(config));

  static readonly layerTest = (overrides: Partial<AppConfigShape> = {}): Layer.Layer<AppConfig> =>
    Layer.succeed(
      AppConfig,
      AppConfig.of({
        ...buildAppConfig(ENV, {}),
        ...overrides,
      })
    );
}
