import { Database, recordExternalEventReceipt, resolveDiscordExternalConversationWindow } from "@neobuni/db";
import { Context, Effect, Layer, Schema } from "effect";
import { EffectRunner } from "../effect/runner";
import { ProviderService } from "../providers/ProviderService";
import { runExternalMessageTurn } from "../runtime/run-external-message-turn";
import { DiscordService } from "./discord";
import type { DiscordGatewayInboundPrompt } from "./discord-gateway-normalize";
import { discordGatewayInboundPromptSchema } from "./discord-gateway-normalize";
import { errorMessage, integrationError, provideDatabase, type ServiceError, trimmedNonEmptyString } from "./internal";

const discordInboundRequestSchema = Schema.Struct({
  profileId: trimmedNonEmptyString,
  inboundPrompt: discordGatewayInboundPromptSchema,
});
type DiscordInboundRequest = (typeof discordInboundRequestSchema)["Type"];
interface DiscordInboundPromptInput {
  externalThreadId: string;
  latestUserText: string;
  profileId: string;
  scopeKey: string;
}
interface DiscordInboundRuntimeInput {
  clientTimezone: string | null;
  conversationId: string;
  externalThreadId: string;
  latestUserText: string;
  platform: "discord";
  profileId: string;
}
interface DiscordInboundServiceOptions {
  runExternalMessageTurn?: (input: DiscordInboundRuntimeInput) => Effect.Effect<{ assistantText: string }, ServiceError>;
}
interface DiscordInboundServiceShape {
  executePrompt: (input: DiscordInboundPromptInput) => Effect.Effect<{ conversationId: string; assistantText: string }, ServiceError>;
  handleInboundMessage: (input: DiscordInboundRequest) => Effect.Effect<
    {
      duplicate: boolean;
      delivered: boolean;
      assistantText: string;
      messageId: string | null;
    },
    ServiceError
  >;
}

const defaultRuntime = (input: DiscordInboundRuntimeInput) =>
  runExternalMessageTurn(input).pipe(Effect.mapError((cause) => integrationError("discord", "runExternalMessageTurn", errorMessage(cause))));

const makeDiscordInboundService = (
  options: DiscordInboundServiceOptions,
  database: Database["Service"],
  discord: DiscordService["Service"],
  provider: ProviderService["Service"],
  runner: EffectRunner["Service"]
) => {
  const runDb = provideDatabase(database);
  const runtime = options.runExternalMessageTurn ?? defaultRuntime;

  const executePrompt = Effect.fnUntraced(function* (input: DiscordInboundPromptInput) {
    const window = yield* runDb(resolveDiscordExternalConversationWindow({ profileId: input.profileId, scopeKey: input.scopeKey }));
    const result = yield* runtime({
      profileId: input.profileId,
      conversationId: window.conversationId,
      latestUserText: input.latestUserText,
      platform: "discord",
      externalThreadId: input.externalThreadId,
      clientTimezone: null,
    }).pipe(Effect.provideService(Database, database), Effect.provideService(ProviderService, provider), Effect.provideService(EffectRunner, runner));
    return { conversationId: window.conversationId, assistantText: result.assistantText };
  });

  const handleInboundMessage = Effect.fnUntraced(function* (input: DiscordInboundRequest) {
    const receipt = yield* runDb(
      recordExternalEventReceipt({
        profileId: input.profileId,
        platform: "discord",
        eventId: input.inboundPrompt.eventId,
      })
    );
    if (!receipt.inserted) {
      return { duplicate: true, delivered: false, assistantText: "", messageId: null };
    }
    const result = yield* executePrompt({
      profileId: input.profileId,
      scopeKey: input.inboundPrompt.scopeKey,
      latestUserText: input.inboundPrompt.latestUserText,
      externalThreadId: input.inboundPrompt.eventId,
    });
    const assistantText = result.assistantText.length > 0 ? result.assistantText : "I could not produce a reply.";
    const delivery = yield* discord.sendMessage(input.profileId, {
      targetId: input.inboundPrompt.targetId,
      message: { type: "text", text: assistantText },
    });
    return { duplicate: false, delivered: delivery.delivered, assistantText, messageId: delivery.messageId };
  });

  return Effect.succeed(DiscordInboundService.of({ executePrompt, handleInboundMessage }));
};

export class DiscordInboundService extends Context.Service<DiscordInboundService, DiscordInboundServiceShape>()(
  "@neobuni/server/integrations/DiscordInboundService"
) {
  static readonly layerFromConfig = (
    options: DiscordInboundServiceOptions = {}
  ): Layer.Layer<DiscordInboundService, never, Database | DiscordService | ProviderService | EffectRunner> =>
    Layer.effect(
      DiscordInboundService,
      Effect.gen(function* () {
        return yield* makeDiscordInboundService(options, yield* Database, yield* DiscordService, yield* ProviderService, yield* EffectRunner);
      })
    );
  static readonly layer = DiscordInboundService.layerFromConfig();
}

export type {
  DiscordGatewayInboundPrompt,
  DiscordInboundPromptInput,
  DiscordInboundRequest,
  DiscordInboundRuntimeInput,
  DiscordInboundServiceOptions,
  DiscordInboundServiceShape,
};
export { discordInboundRequestSchema };
