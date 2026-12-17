import type { Client } from "@libsql/client";
import { messageKindSchema, messageRoleSchema } from "@neobuni/contracts";
import { makeConversation, makeMessage } from "@neobuni/core";
import { Effect, Schema } from "effect";

import { DbError } from "../client";
import { clientQuery as cq } from "../repo-helpers";
import { decodeValue, idSchema, isoDateTimeSchema, jsonRecordSchema, parseJson } from "../schema-codec";
import {
  DISCORD_EXTERNAL_CONVERSATION_ROLLOVER_LIMITS,
  type DiscordExternalConversationRolloverLimits,
  type DiscordExternalConversationRolloverReason,
  decideDiscordExternalConversationRollover,
  discordExternalConversationRolloverReasonSchema,
  estimateDiscordExternalConversationTokens,
  selectDiscordExternalConversationSeedMessages,
} from "./discord-external-conversation-rollover";

type QueryExecutor = Pick<Client, "execute">;
const positiveInt = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1));
const resolveDiscordExternalConversationWindowLifecycleSchema = Schema.Literals(["created", "reused", "rolled_over", "repaired"]);
const resolveDiscordExternalConversationWindowInputSchema = Schema.Struct({
  profileId: idSchema,
  scopeKey: Schema.Trim.check(Schema.isMinLength(1)),
  now: Schema.optional(isoDateTimeSchema),
  limits: Schema.optional(
    Schema.Struct({
      maxWindowMessageCount: Schema.optional(positiveInt),
      maxWindowEstimatedTokens: Schema.optional(positiveInt),
      maxWindowIdleMs: Schema.optional(positiveInt),
      seedMessageCount: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
    })
  ),
});
const resolveDiscordExternalConversationWindowResultSchema = Schema.Struct({
  conversationId: idSchema,
  lifecycle: resolveDiscordExternalConversationWindowLifecycleSchema,
  rolloverReason: Schema.NullOr(discordExternalConversationRolloverReasonSchema),
  previousConversationId: Schema.NullOr(idSchema),
});
type ResolveDiscordExternalConversationWindowInput = typeof resolveDiscordExternalConversationWindowInputSchema.Type;
type ResolveDiscordExternalConversationWindowLifecycle = typeof resolveDiscordExternalConversationWindowLifecycleSchema.Type;
type ResolveDiscordExternalConversationWindowResult = typeof resolveDiscordExternalConversationWindowResultSchema.Type;

interface DiscordExternalConversationBindingRow {
  conversation_id: string;
  created_at: string;
  id: string;
  last_inbound_at: string | null;
  profile_id: string;
  scope_key: string;
  updated_at: string;
}
interface DiscordConversationRow {
  created_at: string;
  hidden: number;
  id: string;
  model_key: string;
  profile_id: string;
  status: string;
  title: string;
  updated_at: string;
}
interface DiscordMessageRow {
  content: string;
  conversation_id: string;
  created_at: string;
  id: string;
  kind: "text" | "generated" | "event" | "tool_result";
  metadata_json: string;
  role: "system" | "user" | "assistant" | "tool";
  turn_id: string | null;
}

const createConversationRecord = makeConversation();
const createMessageRecord = makeMessage();

const readDiscordBinding = async (
  executor: QueryExecutor,
  input: { profileId: string; scopeKey: string }
): Promise<DiscordExternalConversationBindingRow | null> => {
  const { rows } = await executor.execute({
    sql: `SELECT id, profile_id, scope_key, conversation_id, last_inbound_at, created_at, updated_at
       FROM external_conversation_bindings
       WHERE profile_id = ? AND platform = 'discord' AND scope_type = 'guild_channel' AND scope_key = ?
       LIMIT 1`,
    args: [input.profileId, input.scopeKey],
  });
  const [row] = rows;
  return row
    ? {
        id: String(row.id),
        profile_id: String(row.profile_id),
        scope_key: String(row.scope_key),
        conversation_id: String(row.conversation_id),
        last_inbound_at: typeof row.last_inbound_at === "string" ? row.last_inbound_at : null,
        created_at: String(row.created_at),
        updated_at: String(row.updated_at),
      }
    : null;
};

const readConversation = async (executor: QueryExecutor, conversationId: string): Promise<DiscordConversationRow | null> => {
  const { rows } = await executor.execute({
    sql: `SELECT id, profile_id, title, model_key, hidden, status, created_at, updated_at
       FROM conversations WHERE id = ? LIMIT 1`,
    args: [conversationId],
  });
  const [row] = rows;
  return row
    ? {
        id: String(row.id),
        profile_id: String(row.profile_id),
        title: String(row.title),
        model_key: String(row.model_key),
        hidden: Number(row.hidden),
        status: String(row.status),
        created_at: String(row.created_at),
        updated_at: String(row.updated_at),
      }
    : null;
};

const readConversationMessages = async (executor: QueryExecutor, conversationId: string): Promise<DiscordMessageRow[]> => {
  const { rows } = await executor.execute({
    sql: `SELECT id, conversation_id, turn_id, role, kind, content, metadata_json, created_at
       FROM messages WHERE conversation_id = ? ORDER BY created_at ASC`,
    args: [conversationId],
  });
  return rows.map((row) => ({
    id: String(row.id),
    conversation_id: String(row.conversation_id),
    turn_id: typeof row.turn_id === "string" ? row.turn_id : null,
    role: decodeValue(messageRoleSchema, String(row.role)),
    kind: decodeValue(messageKindSchema, String(row.kind)),
    content: String(row.content),
    metadata_json: String(row.metadata_json),
    created_at: String(row.created_at),
  }));
};

const insertConversation = async (executor: QueryExecutor, input: { profileId: string; scopeKey: string; now: string }) => {
  const record = {
    ...createConversationRecord({ profileId: input.profileId, title: `[discord] ${input.scopeKey}`, modelKey: "default", hidden: true }),
    createdAt: input.now,
    updatedAt: input.now,
  };
  await executor.execute({
    sql: "INSERT INTO conversations (id, profile_id, title, model_key, hidden, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    args: [record.id, record.profileId, record.title, record.modelKey, record.hidden ? 1 : 0, record.status, record.createdAt, record.updatedAt],
  });
  return record;
};

const insertBinding = (executor: QueryExecutor, input: { profileId: string; scopeKey: string; conversationId: string; now: string }) => {
  const record = {
    id: crypto.randomUUID(),
    profileId: input.profileId,
    platform: "discord",
    scopeType: "guild_channel",
    scopeKey: input.scopeKey,
    conversationId: input.conversationId,
    lastInboundAt: input.now,
    createdAt: input.now,
    updatedAt: input.now,
  };
  return executor.execute({
    sql: `INSERT INTO external_conversation_bindings (
      id, profile_id, platform, scope_type, scope_key, conversation_id, last_inbound_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: Object.values(record),
  });
};

const updateBindingConversation = (executor: QueryExecutor, input: { bindingId: string; conversationId: string; lastInboundAt: string; now: string }) =>
  executor.execute({
    sql: "UPDATE external_conversation_bindings SET conversation_id = ?, last_inbound_at = ?, updated_at = ? WHERE id = ?",
    args: [input.conversationId, input.lastInboundAt, input.now, input.bindingId],
  });

const touchBinding = (executor: QueryExecutor, input: { bindingId: string; lastInboundAt: string; now: string }) =>
  executor.execute({
    sql: "UPDATE external_conversation_bindings SET last_inbound_at = ?, updated_at = ? WHERE id = ?",
    args: [input.lastInboundAt, input.now, input.bindingId],
  });

const updateConversationStatus = (executor: QueryExecutor, input: { conversationId: string; status: "active" | "archived"; now: string }) =>
  executor.execute({
    sql: "UPDATE conversations SET status = ?, updated_at = ? WHERE id = ?",
    args: [input.status, input.now, input.conversationId],
  });

const copySeedMessages = async (
  executor: QueryExecutor,
  input: {
    sourceConversationId: string;
    targetConversationId: string;
    messages: DiscordMessageRow[];
    limits: DiscordExternalConversationRolloverLimits;
    now: string;
  }
) => {
  const seedMessages = selectDiscordExternalConversationSeedMessages({
    messages: input.messages.map((message) => ({
      id: message.id,
      role: message.role,
      kind: message.kind,
      content: message.content,
      metadata: parseJson(jsonRecordSchema, message.metadata_json, {}),
      createdAt: message.created_at,
    })),
    seedMessageCount: input.limits.seedMessageCount,
  });
  for (const message of seedMessages) {
    const record = createMessageRecord({
      conversationId: input.targetConversationId,
      turnId: null,
      role: message.role,
      kind: message.kind,
      content: message.content,
      metadata: {
        ...message.metadata,
        rollover: {
          kind: "seed_copy",
          sourceConversationId: input.sourceConversationId,
          sourceMessageId: message.id,
          sourceCreatedAt: message.createdAt,
        },
      },
    });
    await executor.execute({
      sql: "INSERT INTO messages (id, conversation_id, turn_id, role, kind, content, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      args: [record.id, record.conversationId, record.turnId, record.role, record.kind, record.content, record.metadataJson, input.now],
    });
  }
};

const withWriteTransaction = async <A>(client: Client, run: (executor: QueryExecutor) => Promise<A>): Promise<A> => {
  const transaction = await client.transaction("write");
  try {
    const result = await run(transaction);
    await transaction.commit();
    return result;
  } catch (cause) {
    if (!transaction.closed) {
      await transaction.rollback().catch(() => undefined);
    }
    throw cause;
  } finally {
    transaction.close();
  }
};

const buildResult = (input: {
  conversationId: string;
  lifecycle: ResolveDiscordExternalConversationWindowLifecycle;
  rolloverReason: DiscordExternalConversationRolloverReason | null;
  previousConversationId: string | null;
}): ResolveDiscordExternalConversationWindowResult => decodeValue(resolveDiscordExternalConversationWindowResultSchema, input);

export const resolveDiscordExternalConversationWindow = (rawInput: ResolveDiscordExternalConversationWindowInput) =>
  Effect.gen(function* () {
    const input = yield* Schema.decodeUnknownEffect(resolveDiscordExternalConversationWindowInputSchema)(rawInput).pipe(
      Effect.mapError((cause) => new DbError({ operation: "resolveDiscordExternalConversationWindow", cause }))
    );
    const now = input.now ?? new Date().toISOString();
    const limits = { ...DISCORD_EXTERNAL_CONVERSATION_ROLLOVER_LIMITS, ...input.limits };
    return yield* cq("resolveDiscordExternalConversationWindow", (client) =>
      withWriteTransaction(client, async (executor) => {
        const binding = await readDiscordBinding(executor, { profileId: input.profileId, scopeKey: input.scopeKey });
        if (!binding) {
          const conversation = await insertConversation(executor, { profileId: input.profileId, scopeKey: input.scopeKey, now });
          await insertBinding(executor, { profileId: input.profileId, scopeKey: input.scopeKey, conversationId: conversation.id, now });
          return buildResult({ conversationId: conversation.id, lifecycle: "created", rolloverReason: null, previousConversationId: null });
        }
        const existingConversation = await readConversation(executor, binding.conversation_id);
        if (existingConversation?.status !== "active") {
          const conversation = await insertConversation(executor, { profileId: input.profileId, scopeKey: input.scopeKey, now });
          await updateBindingConversation(executor, { bindingId: binding.id, conversationId: conversation.id, lastInboundAt: now, now });
          return buildResult({ conversationId: conversation.id, lifecycle: "repaired", rolloverReason: null, previousConversationId: binding.conversation_id });
        }
        const existingMessages = await readConversationMessages(executor, existingConversation.id);
        const nonSystem = existingMessages.filter((message) => message.role !== "system");
        const totalContentChars = nonSystem.reduce((total, message) => total + message.content.length, 0);
        const rollover = decideDiscordExternalConversationRollover({
          stats: {
            messageCount: nonSystem.length,
            totalContentChars,
            estimatedTokens: estimateDiscordExternalConversationTokens(totalContentChars),
            lastMessageAt: existingMessages.at(-1)?.created_at ?? null,
          },
          now,
          limits,
        });
        if (!rollover.shouldRollover) {
          await touchBinding(executor, { bindingId: binding.id, lastInboundAt: now, now });
          return buildResult({ conversationId: existingConversation.id, lifecycle: "reused", rolloverReason: null, previousConversationId: null });
        }
        const nextConversation = await insertConversation(executor, { profileId: input.profileId, scopeKey: input.scopeKey, now });
        await copySeedMessages(executor, {
          sourceConversationId: existingConversation.id,
          targetConversationId: nextConversation.id,
          messages: existingMessages,
          limits,
          now,
        });
        await updateConversationStatus(executor, { conversationId: existingConversation.id, status: "archived", now });
        await updateBindingConversation(executor, { bindingId: binding.id, conversationId: nextConversation.id, lastInboundAt: now, now });
        return buildResult({
          conversationId: nextConversation.id,
          lifecycle: "rolled_over",
          rolloverReason: rollover.reason,
          previousConversationId: existingConversation.id,
        });
      })
    );
  });

export type {
  ResolveDiscordExternalConversationWindowInput,
  ResolveDiscordExternalConversationWindowLifecycle,
  ResolveDiscordExternalConversationWindowResult,
};
export {
  resolveDiscordExternalConversationWindowInputSchema,
  resolveDiscordExternalConversationWindowLifecycleSchema,
  resolveDiscordExternalConversationWindowResultSchema,
};
