import { makeConversation } from "@neobuni/core";
import { and, desc, eq } from "drizzle-orm";
import { Effect } from "effect";

import { runQueryFirst, runQueryMap, runWrite } from "../repo-helpers";
import { conversationsTable } from "../schema";

const createConversationRecord = makeConversation();

const whereConversation = (input: { profileId?: string; id?: string; includeHidden?: boolean }) => {
  const clauses = [
    input.profileId ? eq(conversationsTable.profileId, input.profileId) : null,
    input.id ? eq(conversationsTable.id, input.id) : null,
    input.includeHidden ? null : eq(conversationsTable.hidden, false),
  ].filter((value) => value !== null);
  return clauses.length === 0 ? undefined : clauses.length === 1 ? (clauses[0] ?? undefined) : and(...clauses);
};

const listConversations = (profileId: string, options?: { includeHidden?: boolean }) =>
  runQueryMap(
    "listConversations",
    (db) =>
      db
        .select()
        .from(conversationsTable)
        .where(
          whereConversation({
            profileId,
            includeHidden: options?.includeHidden,
          })
        )
        .orderBy(desc(conversationsTable.updatedAt)),
    (row) => row
  );

const createConversation = (profileId: string, input: { title: string; modelKey: string; hidden?: boolean }) =>
  Effect.gen(function* () {
    const next = createConversationRecord({
      profileId,
      title: input.title,
      modelKey: input.modelKey,
      hidden: input.hidden ?? false,
    });
    yield* runWrite("createConversation", (db) => db.insert(conversationsTable).values(next));
    return next;
  });

const getConversation = (id: string, options?: { includeHidden?: boolean }) =>
  runQueryFirst("getConversation", (db) =>
    db
      .select()
      .from(conversationsTable)
      .where(whereConversation({ id, includeHidden: options?.includeHidden }))
      .limit(1)
  );

const deleteConversation = (id: string) => runWrite("deleteConversation", (db) => db.delete(conversationsTable).where(eq(conversationsTable.id, id)));

const updateConversationTitle = (id: string, title: string) =>
  runWrite("updateConversationTitle", (db) =>
    db.update(conversationsTable).set({ title, updatedAt: new Date().toISOString() }).where(eq(conversationsTable.id, id))
  );

export { createConversation, deleteConversation, getConversation, listConversations, updateConversationTitle };
