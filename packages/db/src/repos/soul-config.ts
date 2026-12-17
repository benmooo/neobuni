import { type SoulConfig, type SoulConfigInput, soulConfigInputSchema } from "@neobuni/contracts";
import { eq } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { Database, fromPromise } from "../client";
import { buildDefaultSoulConfigInput, SOUL_SCHEMA_VERSION } from "../defaults/soul-config";
import { soulConfigsTable } from "../schema";
import { decodeValue, encodeJson, parseJson } from "../schema-codec";
import { setAgentConfigSoulConfig } from "./agent-config";

const nullableSoulConfigInputSchema = Schema.NullOr(soulConfigInputSchema);

const toSoulConfig = (
  profileId: string,
  metadata: {
    id: string;
    version: number;
    createdAt: string;
    updatedAt: string;
  },
  input: SoulConfigInput
): SoulConfig => ({
  ...input,
  id: metadata.id,
  profileId,
  version: metadata.version,
  createdAt: metadata.createdAt,
  updatedAt: metadata.updatedAt,
});

const findActiveSoulConfigRow = (profileId: string) =>
  Effect.gen(function* () {
    const { db } = yield* Database;
    const agentConfig = yield* fromPromise("findActiveSoulConfigRow", () => db.query.agentConfigsTable.findFirst({ where: { profileId } }));
    const soulConfigId = agentConfig?.soulConfigId;
    if (soulConfigId) {
      const active = yield* fromPromise("findActiveSoulConfigRow", () =>
        db.query.soulConfigsTable.findFirst({
          where: { id: soulConfigId, profileId },
        })
      );
      if (active) {
        return active;
      }
    }
    return yield* fromPromise("findActiveSoulConfigRow", () => db.query.soulConfigsTable.findFirst({ where: { profileId } }));
  });

const getSoulConfig = (profileId: string) =>
  Effect.gen(function* () {
    const existing = yield* findActiveSoulConfigRow(profileId);
    if (!existing) {
      const now = new Date().toISOString();
      return toSoulConfig(
        profileId,
        {
          id: "soul-config-default",
          version: SOUL_SCHEMA_VERSION,
          createdAt: now,
          updatedAt: now,
        },
        buildDefaultSoulConfigInput()
      );
    }
    return toSoulConfig(
      profileId,
      {
        id: existing.id,
        version: existing.version,
        createdAt: existing.createdAt,
        updatedAt: existing.updatedAt,
      },
      parseJson(nullableSoulConfigInputSchema, existing.configJson, null) ?? buildDefaultSoulConfigInput()
    );
  });

const upsertSoulConfig = (profileId: string, input: SoulConfigInput) =>
  Effect.gen(function* () {
    const { db } = yield* Database;
    const existing = yield* findActiveSoulConfigRow(profileId);
    const now = new Date().toISOString();
    const normalizedInput = decodeValue(soulConfigInputSchema, input);
    const configJson = encodeJson(soulConfigInputSchema, normalizedInput);
    if (!existing) {
      const next = {
        id: crypto.randomUUID(),
        profileId,
        version: SOUL_SCHEMA_VERSION,
        configJson,
        createdAt: now,
        updatedAt: now,
      };
      yield* fromPromise("upsertSoulConfig", () => db.insert(soulConfigsTable).values(next));
      yield* setAgentConfigSoulConfig(profileId, next.id);
      return toSoulConfig(
        profileId,
        {
          id: next.id,
          version: next.version,
          createdAt: next.createdAt,
          updatedAt: next.updatedAt,
        },
        normalizedInput
      );
    }
    const updates = {
      version: SOUL_SCHEMA_VERSION,
      configJson,
      updatedAt: now,
    };
    yield* fromPromise("upsertSoulConfig", () => db.update(soulConfigsTable).set(updates).where(eq(soulConfigsTable.id, existing.id)));
    yield* setAgentConfigSoulConfig(profileId, existing.id);
    return toSoulConfig(
      profileId,
      {
        id: existing.id,
        version: updates.version,
        createdAt: existing.createdAt,
        updatedAt: updates.updatedAt,
      },
      normalizedInput
    );
  });

export { getSoulConfig, upsertSoulConfig };
