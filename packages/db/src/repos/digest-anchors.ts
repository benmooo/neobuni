import { eq } from "drizzle-orm";
import { Effect } from "effect";

import { runQuery, runWrite } from "../repo-helpers";
import { digestAnchorsTable } from "../schema";

const getDigestAnchor = (profileId: string, conversationId: string) =>
  runQuery("getDigestAnchor", (db) =>
    db.query.digestAnchorsTable.findFirst({
      where: { profileId, conversation: { id: conversationId } },
    })
  );

const upsertDigestAnchor = (profileId: string, conversationId: string, lastMessageId: string, lastMessageTs: string) =>
  Effect.gen(function* () {
    const existing = yield* getDigestAnchor(profileId, conversationId);
    if (existing) {
      yield* runWrite("upsertDigestAnchor", (db) =>
        db.update(digestAnchorsTable).set({ lastMessageId, lastMessageTs }).where(eq(digestAnchorsTable.id, existing.id))
      );
      return { ...existing, lastMessageId, lastMessageTs };
    }
    const record = {
      id: crypto.randomUUID(),
      profileId,
      conversationId,
      lastMessageId,
      lastMessageTs,
      createdAt: new Date().toISOString(),
    };
    yield* runWrite("upsertDigestAnchor", (db) => db.insert(digestAnchorsTable).values(record));
    return record;
  });

export { getDigestAnchor, upsertDigestAnchor };
