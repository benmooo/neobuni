import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { buildDefaultSoulConfigInput } from "../defaults/soul-config";
import { runQuery, runQueryFirstMap, runWrite } from "../repo-helpers";
import { profilesTable, sessionsTable } from "../schema";
import { upsertAgentConfig } from "./agent-config";
import { upsertSoulConfig } from "./soul-config";

const toProfile = (row: typeof profilesTable.$inferSelect) => row;

const activeProfile = (row: typeof profilesTable.$inferSelect | null | undefined) => (row && row.archivedAt === null ? toProfile(row) : null);

const ensureProfileDefaults = (profileId: string) =>
  Effect.gen(function* () {
    const existingSoulConfig = yield* runQuery("ensureProfileDefaults", (db) => db.query.soulConfigsTable.findFirst({ where: { profileId } }));
    const existingAgentConfig = yield* runQuery("ensureProfileDefaults", (db) => db.query.agentConfigsTable.findFirst({ where: { profileId } }));
    if (!existingSoulConfig) {
      yield* upsertSoulConfig(profileId, buildDefaultSoulConfigInput());
    }
    if (!existingAgentConfig) {
      yield* upsertAgentConfig(profileId, {
        aiName: "Buni",
        avatarUri: "",
        userName: "You",
        userPersona: "",
      });
    }
    return {
      profileId,
      createdSoulConfig: !existingSoulConfig,
      createdAgentConfig: !existingAgentConfig,
    };
  });

const listProfilesForUser = (userId: string) =>
  runQuery("listProfilesForUser", (db) =>
    db.query.profilesTable.findMany({
      where: { ownerUserId: userId },
      orderBy: { createdAt: "asc" },
    })
  ).pipe(Effect.map((rows) => rows.filter((row) => row.archivedAt === null).map(toProfile)));

const getProfileForUser = (userId: string, profileId: string) =>
  runQuery("getProfileForUser", (db) =>
    db.query.profilesTable.findFirst({
      where: { id: profileId, ownerUserId: userId },
    })
  ).pipe(Effect.map(activeProfile));

const createProfileForUser = (userId: string, name: string) =>
  Effect.gen(function* () {
    const now = new Date().toISOString();
    const next = {
      id: crypto.randomUUID(),
      ownerUserId: userId,
      name,
      kind: "personal",
      timezone: null,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    yield* runWrite("createProfileForUser", (db) => db.insert(profilesTable).values(next));
    return next;
  });

const ensurePersonalProfileForUser = (userId: string, userName: string) =>
  Effect.gen(function* () {
    const existing = yield* runQuery("ensurePersonalProfileForUser", (db) =>
      db.query.profilesTable.findFirst({
        where: { ownerUserId: userId },
        orderBy: { createdAt: "asc" },
      })
    );
    if (existing && existing.archivedAt === null) {
      return toProfile(existing);
    }
    const profile = yield* createProfileForUser(userId, userName.trim().length > 0 ? `${userName} 的 Buni` : "My Buni");
    yield* ensureProfileDefaults(profile.id);
    return toProfile(profile);
  });

const getPreferredProfileIdForUser = (userId: string) =>
  Effect.gen(function* () {
    const recentSessions = yield* runQuery("getPreferredProfileIdForUser", (db) =>
      db.query.sessionsTable.findMany({
        where: { userId },
        orderBy: { updatedAt: "desc" },
        limit: 10,
      })
    );
    for (const session of recentSessions) {
      if (!session.activeProfileId) {
        continue;
      }
      const profile = yield* getProfileForUser(userId, session.activeProfileId);
      if (profile) {
        return profile.id;
      }
    }
    const firstProfile = yield* runQuery("getPreferredProfileIdForUser", (db) =>
      db.query.profilesTable.findFirst({
        where: { ownerUserId: userId },
        orderBy: { createdAt: "asc" },
      })
    );
    return firstProfile && firstProfile.archivedAt === null ? firstProfile.id : null;
  });

const getProfile = (profileId: string) =>
  runQueryFirstMap("getProfile", (db) => db.select().from(profilesTable).where(eq(profilesTable.id, profileId)).limit(1), toProfile).pipe(
    Effect.map((profile) => (profile?.archivedAt === null ? profile : null))
  );

const listActiveProfiles = () =>
  runQuery("listActiveProfiles", (db) => db.query.profilesTable.findMany({ orderBy: { createdAt: "asc" } })).pipe(
    Effect.map((rows) => rows.filter((row) => row.archivedAt === null).map(toProfile))
  );

const updateProfile = (profileId: string, input: Partial<{ timezone: string | null }>) =>
  runQueryFirstMap(
    "updateProfile",
    (db) => {
      const current = db
        .select()
        .from(profilesTable)
        .where(eq(profilesTable.id, profileId))
        .limit(1)
        .then((rows) => rows[0] ?? null);
      return current.then((row) =>
        row && row.archivedAt === null
          ? db
              .update(profilesTable)
              .set({
                timezone: input.timezone === undefined ? row.timezone : input.timezone,
                updatedAt: new Date().toISOString(),
              })
              .where(eq(profilesTable.id, profileId))
              .returning()
          : Promise.resolve([])
      );
    },
    toProfile
  );

const setSessionActiveProfile = (sessionId: string, profileId: string) =>
  runWrite("setSessionActiveProfile", (db) =>
    db.update(sessionsTable).set({ activeProfileId: profileId, updatedAt: new Date() }).where(eq(sessionsTable.id, sessionId))
  );

export {
  ensurePersonalProfileForUser,
  getPreferredProfileIdForUser,
  getProfile,
  getProfileForUser,
  listActiveProfiles,
  listProfilesForUser,
  setSessionActiveProfile,
  updateProfile,
};
