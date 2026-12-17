import type { EffectRuntime } from "@neobuni/api/context";
import { AdapterError } from "@neobuni/contracts";
import { getMessagingIntegrationByPlatformAppId, recordExternalEventReceipt } from "@neobuni/db";
import { Effect, Option, Schema } from "effect";
import { Hono, type Context as HonoContext } from "hono";

import { DiscordService } from "../integrations/discord";
import { DiscordInboundService } from "../integrations/discord-inbound";
import { serverRuntimeFacade } from "../runtime/server-runtime";

const discordOptionSchema = Schema.Struct({
  name: Schema.optional(Schema.String),
  type: Schema.optional(Schema.Number),
  value: Schema.optional(Schema.Union([Schema.String, Schema.Number, Schema.Boolean])),
});
const discordInteractionSchema = Schema.Struct({
  application_id: Schema.optional(Schema.String),
  channel_id: Schema.optional(Schema.String),
  data: Schema.optional(
    Schema.Struct({
      name: Schema.optional(Schema.String),
      options: Schema.optional(Schema.Array(discordOptionSchema)),
    })
  ),
  guild_id: Schema.optional(Schema.String),
  id: Schema.optional(Schema.String),
  type: Schema.optional(Schema.Number),
});

type DiscordInteraction = (typeof discordInteractionSchema)["Type"];

const DISCORD_SIGNATURE_HEADER = "x-signature-ed25519";
const DISCORD_TIMESTAMP_HEADER = "x-signature-timestamp";

const readDiscordInteraction = (rawBody: string): DiscordInteraction | null =>
  Option.getOrNull(Schema.decodeUnknownOption(Schema.fromJsonString(discordInteractionSchema))(rawBody));

const buildDiscordScopeKey = (interaction: DiscordInteraction) => {
  if (!interaction.channel_id || interaction.channel_id.trim().length === 0) {
    return null;
  }

  return `${interaction.guild_id?.trim() || "dm"}:${interaction.channel_id.trim()}`;
};

const readDiscordSlashCommandText = (interaction: DiscordInteraction) => {
  const option = interaction.data?.options?.find((item) => typeof item.value === "string" && item.value.trim().length > 0);
  return typeof option?.value === "string" ? option.value.trim() : "";
};

const handleDiscordEvent = Effect.fnUntraced(function* (c: HonoContext) {
  const rawBody = yield* Effect.tryPromise({
    try: () => c.req.raw.clone().text(),
    catch: (cause) => new AdapterError({ operation: "readDiscordWebhookBody", message: "Failed to read Discord webhook body", cause }),
  });
  const interaction = readDiscordInteraction(rawBody);

  if (!interaction) {
    return c.json({ error: "Invalid JSON body" }, 400);
  }

  if (!interaction.application_id || interaction.application_id.trim().length === 0) {
    return c.json({ error: "Discord interaction is missing application_id" }, 400);
  }

  const integration = yield* getMessagingIntegrationByPlatformAppId("discord", interaction.application_id);

  if (!integration || integration.publicKey.trim().length === 0) {
    return c.json({ error: "Discord integration not configured" }, 404);
  }

  const timestamp = c.req.header(DISCORD_TIMESTAMP_HEADER);
  const signature = c.req.header(DISCORD_SIGNATURE_HEADER);

  if (!(timestamp && signature)) {
    return c.json({ error: "Missing Discord signature headers" }, 401);
  }

  const discord = yield* DiscordService;
  if (
    !discord.verifyInteractionSignature({
      publicKey: integration.publicKey,
      rawBody,
      signature,
      timestamp,
    })
  ) {
    return c.json({ error: "Invalid Discord signature" }, 401);
  }

  if (interaction.type === 1) {
    return c.json({ type: 1 }, 200);
  }

  if (!interaction.id || interaction.id.trim().length === 0) {
    return c.json({ error: "Discord interaction is missing id" }, 400);
  }

  const receipt = yield* recordExternalEventReceipt({
    eventId: interaction.id,
    platform: "discord",
    profileId: integration.profileId,
  });

  if (!receipt.inserted) {
    return c.json(
      {
        data: { content: "Duplicate interaction ignored." },
        type: 4,
      },
      200
    );
  }

  if (interaction.type === 2 && interaction.data?.name === "buni") {
    const scopeKey = buildDiscordScopeKey(interaction);
    if (!scopeKey) {
      return c.json({ error: "Discord interaction is missing channel_id" }, 400);
    }

    const latestUserText = readDiscordSlashCommandText(interaction);
    if (latestUserText.length === 0) {
      return c.json(
        {
          data: { content: "Please provide a prompt for /buni." },
          type: 4,
        },
        200
      );
    }

    const inbound = yield* DiscordInboundService;
    const runtimeResult = yield* inbound.executePrompt({
      externalThreadId: interaction.id,
      latestUserText,
      profileId: integration.profileId,
      scopeKey,
    });

    return c.json(
      {
        data: {
          content: runtimeResult.assistantText.length > 0 ? runtimeResult.assistantText : "I could not produce a reply.",
        },
        type: 4,
      },
      200
    );
  }

  return c.json(
    {
      data: { content: "Unsupported Discord interaction." },
      type: 4,
    },
    200
  );
});

const createDiscordIntegrationRoutes = ({ runtime = serverRuntimeFacade }: { runtime?: EffectRuntime } = {}) =>
  new Hono().post("/events", async (c) => runtime.runPromise(handleDiscordEvent(c)));

const discordIntegrationRoutes = createDiscordIntegrationRoutes();

export { buildDiscordScopeKey, createDiscordIntegrationRoutes, discordIntegrationRoutes, readDiscordSlashCommandText };
