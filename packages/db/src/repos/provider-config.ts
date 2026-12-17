import { OPENCODE_DEFAULT_BASE_URL, type ProviderProtocol, type ProviderVendor, providerProtocolSchema, providerVendorSchema } from "@neobuni/contracts";
import { and, eq } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";

import { runQuery, runQueryFirstMap, runWrite } from "../repo-helpers";
import { providerConfigsTable } from "../schema";
import { decodeValue, encodeJson, jsonRecordSchema, parseJson, providerSlotSchema } from "../schema-codec";

type Slot = "chat" | "memory_embedding" | "memory_reasoning" | "web_search";

const deriveProtocol = (provider: ProviderVendor, slot: Slot): ProviderProtocol => {
  if (provider === "mock") {
    return "mock";
  }
  if (provider === "anthropic") {
    return "anthropic";
  }
  if (provider === "deepseek") {
    return slot === "chat" ? "anthropic" : "openai";
  }
  return "openai";
};

const deriveBaseUrl = (input: { provider: ProviderVendor; slot: Slot; protocol: ProviderProtocol; baseUrl: string }) => {
  const normalized = input.baseUrl.trim();
  if (input.provider === "deepseek") {
    if (
      input.slot === "chat" &&
      input.protocol === "anthropic" &&
      (normalized.length === 0 || normalized === "https://api.deepseek.com" || normalized === "https://api.deepseek.com/v1")
    ) {
      return "https://api.deepseek.com/anthropic";
    }
    if (input.protocol === "openai" && (normalized.length === 0 || normalized === "https://api.deepseek.com/v1")) {
      return "https://api.deepseek.com";
    }
  }
  if (input.provider === "qwen" && normalized.length === 0) {
    return "https://dashscope.aliyuncs.com/compatible-mode/v1";
  }
  if (input.provider === "openrouter" && normalized.length === 0) {
    return "https://openrouter.ai/api/v1";
  }
  if (input.provider === "opencode" && normalized.length === 0) {
    return OPENCODE_DEFAULT_BASE_URL;
  }
  return normalized;
};

const normalize = (row: typeof providerConfigsTable.$inferSelect) => {
  const { provider: rawProvider, slot: rawSlot, protocol: rawProtocol, baseUrl: rawBaseUrl, metadataJson, ...rest } = row;
  const provider = Option.getOrElse(Schema.decodeUnknownOption(providerVendorSchema)(rawProvider), () => "mock" as const);
  const slot = decodeValue(providerSlotSchema, rawSlot);
  const protocol = Option.getOrElse(Schema.decodeUnknownOption(providerProtocolSchema)(rawProtocol), () => deriveProtocol(provider, slot));
  return {
    ...rest,
    slot,
    provider,
    protocol,
    baseUrl: deriveBaseUrl({
      provider,
      slot,
      protocol,
      baseUrl: rawBaseUrl,
    }),
    metadata: parseJson(jsonRecordSchema, metadataJson, {}),
  };
};

const getProviderConfigBySlot = (profileId: string, slot: Slot) =>
  runQueryFirstMap(
    "getProviderConfigBySlot",
    (db) =>
      db
        .select()
        .from(providerConfigsTable)
        .where(and(eq(providerConfigsTable.profileId, profileId), eq(providerConfigsTable.slot, slot)))
        .limit(1),
    normalize
  );

const findProviderConfig = (profileId: string, slot: Slot) =>
  runQuery("getProviderConfigBySlot", (db) =>
    db.query.providerConfigsTable.findFirst({
      where: { profileId, slot },
    })
  );

const getProviderConfig = (profileId: string) =>
  getProviderConfigBySlot(profileId, "chat").pipe(
    Effect.map((config) => {
      if (config) {
        return config;
      }
      const now = new Date().toISOString();
      return {
        id: "provider-config-default",
        profileId,
        slot: "chat" as const,
        provider: "mock" as const,
        protocol: "mock" as const,
        model: "buni-mock",
        apiKey: "",
        baseUrl: "",
        enabled: true,
        metadata: {},
        createdAt: now,
        updatedAt: now,
      };
    })
  );

const getMemoryEmbeddingProviderConfig = (profileId: string) => getProviderConfigBySlot(profileId, "memory_embedding");
const getMemoryReasoningProviderConfig = (profileId: string) => getProviderConfigBySlot(profileId, "memory_reasoning");
const getWebSearchProviderConfig = (profileId: string) => getProviderConfigBySlot(profileId, "web_search");

const upsertProviderConfig = (
  profileId: string,
  slot: Slot,
  input: {
    provider: ProviderVendor;
    protocol?: ProviderProtocol;
    model: string;
    apiKey: string;
    baseUrl: string;
    enabled: boolean;
    metadata?: Record<string, unknown>;
  }
) =>
  Effect.gen(function* () {
    const normalizedSlot = decodeValue(providerSlotSchema, slot);
    const normalizedProvider = decodeValue(providerVendorSchema, input.provider);
    const existing = yield* findProviderConfig(profileId, normalizedSlot);
    const protocol = input.protocol === undefined ? deriveProtocol(normalizedProvider, normalizedSlot) : decodeValue(providerProtocolSchema, input.protocol);
    const now = new Date().toISOString();
    const metadataJson = input.metadata === undefined ? encodeJson(jsonRecordSchema, {}) : encodeJson(jsonRecordSchema, input.metadata);
    if (!existing) {
      const next = {
        id: crypto.randomUUID(),
        profileId,
        slot: normalizedSlot,
        provider: normalizedProvider,
        protocol,
        model: input.model,
        apiKey: input.apiKey,
        baseUrl: input.baseUrl,
        enabled: input.enabled,
        metadataJson,
        createdAt: now,
        updatedAt: now,
      };
      yield* runWrite("upsertProviderConfig", (db) => db.insert(providerConfigsTable).values(next));
      return normalize(next);
    }
    const updates = {
      provider: normalizedProvider,
      protocol,
      model: input.model,
      apiKey: input.apiKey,
      baseUrl: input.baseUrl,
      enabled: input.enabled,
      metadataJson: input.metadata === undefined ? existing.metadataJson : metadataJson,
      updatedAt: now,
    };
    yield* runWrite("upsertProviderConfig", (db) => db.update(providerConfigsTable).set(updates).where(eq(providerConfigsTable.id, existing.id)));
    return normalize({ ...existing, ...updates });
  });

export {
  getMemoryEmbeddingProviderConfig,
  getMemoryReasoningProviderConfig,
  getProviderConfig,
  getProviderConfigBySlot,
  getWebSearchProviderConfig,
  upsertProviderConfig,
};
