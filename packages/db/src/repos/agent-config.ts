import { eq } from "drizzle-orm";
import { Effect } from "effect";

import { runQuery, runWrite } from "../repo-helpers";
import * as schema from "../schema";

const findAgentConfig = (profileId: string) => runQuery("getAgentConfig", (db) => db.query.agentConfigsTable.findFirst({ where: { profileId } }));

const resolveActiveSoulConfigId = (profileId: string, current: string | null | undefined) =>
  Effect.gen(function* () {
    if (current) {
      const active = yield* runQuery("resolveActiveSoulConfigId", (db) =>
        db.query.soulConfigsTable.findFirst({
          where: { id: current, profileId },
        })
      );
      if (active) {
        return active.id;
      }
    }
    const fallback = yield* runQuery("resolveActiveSoulConfigId", (db) => db.query.soulConfigsTable.findFirst({ where: { profileId } }));
    return fallback?.id ?? null;
  });

const getAgentConfig = (profileId: string) =>
  Effect.gen(function* () {
    const existing = yield* findAgentConfig(profileId);
    if (existing) {
      const soulConfigId = yield* resolveActiveSoulConfigId(profileId, existing.soulConfigId);
      return {
        id: existing.id,
        profileId: existing.profileId,
        soulConfigId,
        aiName: existing.aiName,
        avatarUri: existing.avatarUri ?? "",
        userName: existing.userName,
        userPersona: existing.userPersona,
        createdAt: existing.createdAt,
        updatedAt: existing.updatedAt,
      };
    }
    const now = new Date().toISOString();
    return {
      id: "agent-config-default",
      profileId,
      soulConfigId: yield* resolveActiveSoulConfigId(profileId, null),
      aiName: "Buni",
      avatarUri: "",
      userName: "You",
      userPersona: "",
      createdAt: now,
      updatedAt: now,
    };
  });

const upsertAgentConfig = (
  profileId: string,
  input: {
    aiName: string;
    avatarUri: string;
    userName: string;
    userPersona: string;
  }
) =>
  Effect.gen(function* () {
    const existing = yield* findAgentConfig(profileId);
    const now = new Date().toISOString();
    const soulConfigId = yield* resolveActiveSoulConfigId(profileId, existing?.soulConfigId);
    const avatarUri = input.avatarUri.trim();
    if (!existing) {
      const next = {
        id: crypto.randomUUID(),
        profileId,
        soulConfigId,
        aiName: input.aiName,
        avatarUri: avatarUri.length > 0 ? avatarUri : null,
        userName: input.userName,
        userPersona: input.userPersona,
        createdAt: now,
        updatedAt: now,
      };
      yield* runWrite("upsertAgentConfig", (db) => db.insert(schema.agentConfigsTable).values(next));
      return { ...next, avatarUri };
    }
    yield* runWrite("upsertAgentConfig", (db) =>
      db
        .update(schema.agentConfigsTable)
        .set({
          soulConfigId,
          aiName: input.aiName,
          avatarUri: avatarUri.length > 0 ? avatarUri : null,
          userName: input.userName,
          userPersona: input.userPersona,
          updatedAt: now,
        })
        .where(eq(schema.agentConfigsTable.id, existing.id))
    );
    return {
      ...existing,
      soulConfigId,
      aiName: input.aiName,
      avatarUri,
      userName: input.userName,
      userPersona: input.userPersona,
      updatedAt: now,
    };
  });

const setAgentConfigSoulConfig = (profileId: string, soulConfigId: string) =>
  Effect.gen(function* () {
    const existing = yield* findAgentConfig(profileId);
    if (!existing) {
      return null;
    }
    const updatedAt = new Date().toISOString();
    yield* runWrite("setAgentConfigSoulConfig", (db) =>
      db.update(schema.agentConfigsTable).set({ soulConfigId, updatedAt }).where(eq(schema.agentConfigsTable.id, existing.id))
    );
    return { ...existing, soulConfigId, updatedAt };
  });

export { getAgentConfig, setAgentConfigSoulConfig, upsertAgentConfig };
