import type { EffectRuntime } from "@neobuni/api/context";
import { Auth } from "@neobuni/auth";
import { cleanupRunningRuntimeTurns, Database, ensureSchema } from "@neobuni/db";
import { Effect, Layer, ManagedRuntime } from "effect";

import { ActionRunWorker } from "../action-runs/worker";
import { AppConfig, type AppConfigShape, buildAppConfig } from "../config";
import { InitiativeWorker } from "../decision/initiative-worker";
import { BackgroundTasks } from "../effect/background-tasks";
import { HttpClient } from "../effect/http";
import { EffectRunner } from "../effect/runner";
import { DiscordService } from "../integrations/discord";
import { DiscordInboundService } from "../integrations/discord-inbound";
import { FeishuService } from "../integrations/feishu";
import { FeishuToolSuiteService } from "../integrations/feishu-tool-suite";
import { MessagingService } from "../integrations/messaging";
import { NewsService } from "../integrations/news/newsnow";
import { QqService } from "../integrations/qq";
import { TelegramService } from "../integrations/telegram";
import { WebSearchService } from "../integrations/web/provider";
import { ProviderService } from "../providers/ProviderService";
import { ScheduleMaterializer } from "../schedules/materializer";
import { StudyReminderWorker } from "../study/reminder-worker";
import { StudyScoutWorker } from "../study/scout-worker";
import { HeadlessTaskTurnRunner, TaskRunWorker } from "../task-runs/worker";

const createBaseLayer = (config: AppConfigShape, runtimeBox: { current: EffectRuntime | null }) => {
  const infra = Layer.mergeAll(Layer.succeed(AppConfig, AppConfig.of(config)), Database.layerFromConfig(config.database), HttpClient.layer);
  const effectRunnerLayer = Layer.sync(EffectRunner, () => {
    if (!runtimeBox.current) {
      throw new Error("Server runtime is not initialized");
    }
    return EffectRunner.of(runtimeBox.current);
  });
  const providerLayer = ProviderService.layer.pipe(Layer.provide(infra));
  const channels = Layer.mergeAll(DiscordService.layer, TelegramService.layer, FeishuService.layer, QqService.layer).pipe(Layer.provide(infra));
  return Layer.mergeAll(
    infra,
    effectRunnerLayer,
    BackgroundTasks.layer,
    Auth.layer(config.auth).pipe(Layer.provide(infra)),
    providerLayer,
    WebSearchService.layer.pipe(Layer.provide(infra)),
    NewsService.layer.pipe(Layer.provide(infra)),
    channels,
    MessagingService.layer.pipe(Layer.provide(channels)),
    FeishuToolSuiteService.layer.pipe(Layer.provide(Layer.mergeAll(infra, channels))),
    DiscordInboundService.layer.pipe(Layer.provideMerge(Layer.mergeAll(infra, channels, providerLayer, effectRunnerLayer)))
  );
};

const runtimeBox: { current: EffectRuntime | null } = { current: null };
const baseLayer = createBaseLayer(buildAppConfig(), runtimeBox);

const workerServices = Layer.mergeAll(
  HeadlessTaskTurnRunner.layer,
  ScheduleMaterializer.layer,
  TaskRunWorker.layer.pipe(Layer.provide(HeadlessTaskTurnRunner.layer)),
  ActionRunWorker.layer,
  InitiativeWorker.layer,
  StudyReminderWorker.layer,
  StudyScoutWorker.layer
);
const workerLayer = workerServices.pipe(Layer.provideMerge(baseLayer));

const appLayer = Layer.effectDiscard(
  Effect.gen(function* () {
    yield* ensureSchema;
    const recovery = yield* cleanupRunningRuntimeTurns({
      status: "aborted",
      reason: "server_startup_recovery",
    });
    if (recovery.turnCount > 0) {
      yield* Effect.logWarning(`[neobuni/server] recovered ${recovery.turnCount} runtime turn(s) and ${recovery.spanCount} span(s)`);
    }
    const materializer = yield* ScheduleMaterializer;
    const taskRunWorker = yield* TaskRunWorker;
    const actionRunWorker = yield* ActionRunWorker;
    const initiativeWorker = yield* InitiativeWorker;
    const reminderWorker = yield* StudyReminderWorker;
    const scoutWorker = yield* StudyScoutWorker;
    yield* Effect.forkScoped(materializer.runLoop);
    yield* Effect.forkScoped(taskRunWorker.runLoop);
    yield* Effect.forkScoped(actionRunWorker.runLoop);
    yield* Effect.forkScoped(initiativeWorker.runLoop);
    yield* Effect.forkScoped(reminderWorker.runLoop);
    yield* Effect.forkScoped(scoutWorker.runLoop);
    yield* Effect.logInfo("[neobuni/server] runtime started");
  }).pipe(Effect.withSpan("server.bootstrap"))
).pipe(Layer.provideMerge(workerLayer));

export const serverLayer = appLayer;
export const serverRuntime = ManagedRuntime.make(serverLayer);

export const serverRuntimeFacade: EffectRuntime = {
  runPromise: <A, E, R>(effect: Effect.Effect<A, E, R>) => serverRuntime.runPromise(effect as unknown as Effect.Effect<A, E, never>),
};

runtimeBox.current = serverRuntimeFacade;
