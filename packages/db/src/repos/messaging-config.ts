import { type MessagingPlatform, messagingPlatformSchema } from "@neobuni/contracts";
import { and, asc, eq } from "drizzle-orm";
import { Effect } from "effect";

import { oneMap, q, write } from "../repo-helpers";
import { externalConversationBindingsTable, externalEventReceiptsTable, messagingIntegrationsTable, messagingTargetsTable } from "../schema";
import { decodeValue, encodeJson, externalConversationScopeTypeSchema, jsonRecordSchema, parseJson } from "../schema-codec";

type ExternalConversationScopeType = "guild_channel" | "telegram_chat";
interface StoredMessagingTarget {
  alias: string;
  enabled: boolean;
  label: string;
  metadata: Record<string, unknown>;
  platform: MessagingPlatform;
  targetId: string;
  targetType: string;
}
interface StoredMessagingPlatformConfig {
  appId: string;
  appSecret: string;
  baseUrl: string;
  botToken: string;
  createdAt: string;
  enabled: boolean;
  id: string;
  metadata: Record<string, unknown>;
  platform: MessagingPlatform;
  profileId: string;
  publicKey: string;
  source: "database";
  targets: StoredMessagingTarget[];
  updatedAt: string;
  webhookSecret: string;
}
type StoredMessagingIntegration = Omit<StoredMessagingPlatformConfig, "source" | "targets">;
interface StoredExternalConversationBinding {
  conversationId: string;
  createdAt: string;
  id: string;
  lastInboundAt: string | null;
  platform: MessagingPlatform;
  profileId: string;
  scopeKey: string;
  scopeType: ExternalConversationScopeType;
  updatedAt: string;
}
interface StoredExternalEventReceipt {
  eventId: string;
  id: string;
  platform: MessagingPlatform;
  profileId: string;
  receivedAt: string;
}
interface MessagingPlatformTargetInput {
  alias: string;
  enabled: boolean;
  label: string;
  metadata: Record<string, unknown>;
  targetId: string;
  targetType: string;
}
interface MessagingPlatformConfigInput {
  appId: string;
  appSecret?: string;
  baseUrl?: string;
  botToken: string;
  enabled: boolean;
  metadata: Record<string, unknown>;
  publicKey: string;
  targets: MessagingPlatformTargetInput[];
  webhookSecret: string;
}

const optional = (value: string | null | undefined) => value?.trim() ?? "";

const toStoredMessagingTarget = (row: typeof messagingTargetsTable.$inferSelect): StoredMessagingTarget => {
  const { id: _i, profileId: _p, createdAt: _c, updatedAt: _u, platform, metadataJson, ...rest } = row;
  return { ...rest, platform: decodeValue(messagingPlatformSchema, platform), metadata: parseJson(jsonRecordSchema, metadataJson, {}) };
};

const toStoredMessagingIntegration = (row: typeof messagingIntegrationsTable.$inferSelect): StoredMessagingIntegration => {
  const { platform, metadataJson, appId, appSecret, publicKey, webhookSecret, baseUrl, ...rest } = row;
  return {
    ...rest,
    platform: decodeValue(messagingPlatformSchema, platform),
    appId: optional(appId),
    appSecret: optional(appSecret),
    publicKey: optional(publicKey),
    webhookSecret: optional(webhookSecret),
    baseUrl: optional(baseUrl),
    metadata: parseJson(jsonRecordSchema, metadataJson, {}),
  };
};

const toExternalConversationBinding = (row: typeof externalConversationBindingsTable.$inferSelect): StoredExternalConversationBinding => {
  const { platform, scopeType, ...rest } = row;
  return {
    ...rest,
    platform: decodeValue(messagingPlatformSchema, platform),
    scopeType: decodeValue(externalConversationScopeTypeSchema, scopeType),
  };
};

const toExternalEventReceipt = (row: typeof externalEventReceiptsTable.$inferSelect): StoredExternalEventReceipt => {
  const { platform, ...rest } = row;
  return { ...rest, platform: decodeValue(messagingPlatformSchema, platform) };
};

const findIntegration = (operation: string, where: Partial<{ profileId: string; platform: MessagingPlatform; appId: string; webhookSecret: string }>) =>
  q(operation, async (db) => {
    try {
      return await db.query.messagingIntegrationsTable.findFirst({ where });
    } catch {
      return null;
    }
  }).pipe(Effect.map((row) => (row ? toStoredMessagingIntegration(row) : null)));

export const getStoredMessagingIntegration = (profileId: string, platform: MessagingPlatform) =>
  findIntegration("getStoredMessagingIntegration", { profileId, platform });

export const getMessagingIntegrationByPlatformAppId = (platform: MessagingPlatform, appId: string) => {
  const normalized = optional(appId);
  return normalized.length === 0 ? Effect.succeed(null) : findIntegration("getMessagingIntegrationByPlatformAppId", { platform, appId: normalized });
};

export const getMessagingIntegrationByWebhookSecret = (platform: MessagingPlatform, webhookSecret: string) => {
  const normalized = optional(webhookSecret);
  return normalized.length === 0 ? Effect.succeed(null) : findIntegration("getMessagingIntegrationByWebhookSecret", { platform, webhookSecret: normalized });
};

export const listStoredMessagingTargets = (profileId: string, platform?: MessagingPlatform) =>
  q("listStoredMessagingTargets", async (db) => {
    try {
      return await db
        .select()
        .from(messagingTargetsTable)
        .where(
          platform
            ? and(eq(messagingTargetsTable.profileId, profileId), eq(messagingTargetsTable.platform, platform))
            : eq(messagingTargetsTable.profileId, profileId)
        )
        .orderBy(asc(messagingTargetsTable.platform), asc(messagingTargetsTable.alias));
    } catch {
      return [];
    }
  }).pipe(Effect.map((rows) => rows.map(toStoredMessagingTarget)));

export const getStoredMessagingPlatformConfig = (profileId: string, platform: MessagingPlatform) =>
  Effect.gen(function* () {
    const integration = yield* getStoredMessagingIntegration(profileId, platform);
    const targets = yield* listStoredMessagingTargets(profileId, platform);
    if (!integration && targets.length === 0) {
      return null;
    }
    const now = new Date().toISOString();
    return {
      id: integration?.id ?? `${platform}-messaging-config-default`,
      profileId,
      platform,
      source: "database" as const,
      enabled: integration?.enabled ?? false,
      botToken: integration?.botToken ?? "",
      appId: integration?.appId ?? "",
      appSecret: integration?.appSecret ?? "",
      publicKey: integration?.publicKey ?? "",
      webhookSecret: integration?.webhookSecret ?? "",
      baseUrl: integration?.baseUrl ?? "",
      metadata: integration?.metadata ?? {},
      targets,
      createdAt: integration?.createdAt ?? now,
      updatedAt: integration?.updatedAt ?? now,
    } satisfies StoredMessagingPlatformConfig;
  });

export const upsertMessagingPlatformConfig = (profileId: string, platform: MessagingPlatform, input: MessagingPlatformConfigInput) =>
  Effect.gen(function* () {
    const existing = yield* getStoredMessagingIntegration(profileId, platform);
    const now = new Date().toISOString();
    const fields = {
      enabled: input.enabled,
      botToken: optional(input.botToken),
      appId: optional(input.appId),
      appSecret: optional(input.appSecret),
      publicKey: optional(input.publicKey),
      webhookSecret: optional(input.webhookSecret),
      baseUrl: optional(input.baseUrl),
      metadataJson: encodeJson(jsonRecordSchema, input.metadata),
    };
    yield* write(
      "upsertMessagingPlatformConfig",
      existing
        ? (db) =>
            db
              .update(messagingIntegrationsTable)
              .set({ ...fields, updatedAt: now })
              .where(eq(messagingIntegrationsTable.id, existing.id))
        : (db) => db.insert(messagingIntegrationsTable).values({ id: crypto.randomUUID(), profileId, platform, ...fields, createdAt: now, updatedAt: now })
    );
    yield* write("upsertMessagingPlatformConfig", (db) =>
      db.delete(messagingTargetsTable).where(and(eq(messagingTargetsTable.profileId, profileId), eq(messagingTargetsTable.platform, platform)))
    );
    if (input.targets.length > 0) {
      yield* write("upsertMessagingPlatformConfig", (db) =>
        db.insert(messagingTargetsTable).values(
          input.targets.map(({ alias, label, targetType, targetId, enabled, metadata }) => ({
            id: crypto.randomUUID(),
            profileId,
            platform,
            alias,
            label,
            targetType,
            targetId,
            enabled,
            metadataJson: encodeJson(jsonRecordSchema, metadata),
            createdAt: now,
            updatedAt: now,
          }))
        )
      );
    }
    return yield* getStoredMessagingPlatformConfig(profileId, platform);
  });

const findExternalConversationBinding = (input: {
  profileId: string;
  platform: MessagingPlatform;
  scopeType: ExternalConversationScopeType;
  scopeKey: string;
}) =>
  q("getExternalConversationBinding", async (db) => {
    try {
      return await db.query.externalConversationBindingsTable.findFirst({
        where: { profileId: input.profileId, platform: input.platform, scopeType: input.scopeType, scopeKey: input.scopeKey },
      });
    } catch {
      return null;
    }
  }).pipe(Effect.map((row) => (row ? toExternalConversationBinding(row) : null)));

export const createExternalConversationBinding = (input: {
  profileId: string;
  platform: MessagingPlatform;
  scopeType: ExternalConversationScopeType;
  scopeKey: string;
  conversationId: string;
}) =>
  Effect.gen(function* () {
    const existing = yield* findExternalConversationBinding(input);
    if (existing) {
      return existing;
    }
    const now = new Date().toISOString();
    const record = { id: crypto.randomUUID(), ...input, lastInboundAt: null, createdAt: now, updatedAt: now };
    yield* write("createExternalConversationBinding", (db) => db.insert(externalConversationBindingsTable).values(record));
    return toExternalConversationBinding(record);
  });

export const getExternalConversationBinding = (input: {
  profileId: string;
  platform: MessagingPlatform;
  scopeType: ExternalConversationScopeType;
  scopeKey: string;
}) => findExternalConversationBinding(input);

export const touchExternalConversationBinding = (input: {
  profileId: string;
  platform: MessagingPlatform;
  scopeType: ExternalConversationScopeType;
  scopeKey: string;
  lastInboundAt: string;
}) =>
  Effect.gen(function* () {
    const existing = yield* findExternalConversationBinding(input);
    if (!existing) {
      return null;
    }
    yield* write("touchExternalConversationBinding", (db) =>
      db
        .update(externalConversationBindingsTable)
        .set({ lastInboundAt: input.lastInboundAt, updatedAt: new Date().toISOString() })
        .where(eq(externalConversationBindingsTable.id, existing.id))
    );
    return yield* findExternalConversationBinding(input);
  });

export const recordExternalEventReceipt = (input: { profileId: string; platform: MessagingPlatform; eventId: string }) =>
  Effect.gen(function* () {
    const existing = yield* oneMap(
      "recordExternalEventReceipt",
      (db) =>
        db
          .select()
          .from(externalEventReceiptsTable)
          .where(
            and(
              eq(externalEventReceiptsTable.profileId, input.profileId),
              eq(externalEventReceiptsTable.platform, input.platform),
              eq(externalEventReceiptsTable.eventId, input.eventId)
            )
          )
          .limit(1),
      toExternalEventReceipt
    );
    if (existing) {
      return { inserted: false as const, receipt: existing };
    }
    const record = { id: crypto.randomUUID(), ...input, receivedAt: new Date().toISOString() };
    yield* write("recordExternalEventReceipt", (db) => db.insert(externalEventReceiptsTable).values(record));
    return { inserted: true as const, receipt: toExternalEventReceipt(record) };
  });

export type {
  ExternalConversationScopeType,
  StoredExternalConversationBinding,
  StoredExternalEventReceipt,
  StoredMessagingIntegration,
  StoredMessagingPlatformConfig,
  StoredMessagingTarget,
};
