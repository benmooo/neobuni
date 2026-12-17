import { messageKindSchema, messageRoleSchema } from "@neobuni/contracts";
import { makeMessage } from "@neobuni/core";
import { and, asc, eq } from "drizzle-orm";
import { Effect } from "effect";

import { runQueryFirstMap, runQueryMap, runWrite } from "../repo-helpers";
import { conversationsTable, messagesTable } from "../schema";
import { decodeValue, encodeJson, jsonRecordSchema, parseJson } from "../schema-codec";

const createMessageRecord = makeMessage();

const toMessage = (row: typeof messagesTable.$inferSelect) => ({
  id: row.id,
  conversationId: row.conversationId,
  turnId: row.turnId,
  role: decodeValue(messageRoleSchema, row.role),
  kind: decodeValue(messageKindSchema, row.kind),
  content: row.content,
  metadata: parseJson(jsonRecordSchema, row.metadataJson, {}),
  createdAt: row.createdAt,
});

const listMessages = (conversationId: string, opts?: { offset?: number; limit?: number }) =>
  runQueryMap(
    "listMessages",
    (db) => {
      let query = db.select().from(messagesTable).where(eq(messagesTable.conversationId, conversationId)).orderBy(asc(messagesTable.createdAt)).$dynamic();
      if (opts?.offset !== undefined) {
        query = query.offset(opts.offset);
      }
      if (opts?.limit !== undefined) {
        query = query.limit(opts.limit);
      }
      return query;
    },
    toMessage
  );

const createMessage = (
  conversationId: string,
  input: {
    turnId?: string | null;
    role: "system" | "user" | "assistant" | "tool";
    kind: "text" | "generated" | "event" | "tool_result";
    content: string;
    metadata: Record<string, unknown>;
  }
) =>
  Effect.gen(function* () {
    const record = {
      ...createMessageRecord({
        conversationId,
        turnId: input.turnId,
        role: input.role,
        kind: input.kind,
        content: input.content,
        metadata: input.metadata,
      }),
      metadataJson: encodeJson(jsonRecordSchema, input.metadata),
    };
    yield* runWrite("createMessage", (db) => db.insert(messagesTable).values(record));
    yield* runWrite("createMessage", (db) =>
      db.update(conversationsTable).set({ updatedAt: record.createdAt }).where(eq(conversationsTable.id, conversationId))
    );
    return {
      id: record.id,
      conversationId: record.conversationId,
      turnId: record.turnId,
      role: record.role,
      kind: record.kind,
      content: record.content,
      metadata: input.metadata,
      createdAt: record.createdAt,
    };
  });

const updateMessage = (conversationId: string, messageId: string, input: { content: string; metadata: Record<string, unknown> }) =>
  Effect.gen(function* () {
    yield* runWrite("updateMessage", (db) =>
      db
        .update(messagesTable)
        .set({
          content: input.content,
          metadataJson: encodeJson(jsonRecordSchema, input.metadata),
        })
        .where(and(eq(messagesTable.id, messageId), eq(messagesTable.conversationId, conversationId)))
    );
    return yield* runQueryFirstMap(
      "updateMessage",
      (db) =>
        db.query.messagesTable.findMany({
          where: { id: messageId, conversationId },
          limit: 1,
        }),
      toMessage
    );
  });

const deleteMessage = (conversationId: string, messageId: string) =>
  Effect.gen(function* () {
    yield* runWrite("deleteMessage", (db) =>
      db.delete(messagesTable).where(and(eq(messagesTable.id, messageId), eq(messagesTable.conversationId, conversationId)))
    );
    return { deleted: true };
  });

export { createMessage, deleteMessage, listMessages, updateMessage };
