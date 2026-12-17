import { markTaskDoneDef, recallMemoryDef, resolveMemoryConflictDef, saveMemoryDef, updateMemoryDef } from "@neobuni/contracts";
import {
  type ComparableMemory,
  detectMemoryConflict,
  extractMemoryKeywords,
  type MemoryConflictKind,
  type ResolvedChatMemoryDraft,
  resolveChatMemoryDraft,
} from "@neobuni/core";
import {
  createMemory,
  createMemoryConflict,
  findMatchingOpenMemoryConflict,
  getMemory,
  getMemoryConflict,
  listMemories,
  updateMemory,
  updateMemoryConflict,
} from "@neobuni/db";
import { Effect } from "effect";

import { syncMemoryEmbedding } from "../memory/memory-write-side-effects";
import { recallMemories } from "../memory/temporal-memory-store";
import { appendToolEvent, defineTool, failNotFound } from "./execute-tool";
import type { ServerToolContext } from "./types";

type StoredMemory = NonNullable<Effect.Success<ReturnType<typeof getMemory>>>;
type StoredMemoryConflict = Effect.Success<ReturnType<typeof createMemoryConflict>>;

const toComparableMemory = (memory: StoredMemory): ComparableMemory => ({
  id: memory.id,
  content: memory.content,
  type: memory.type,
  keywords: memory.keywords,
  unresolved: memory.unresolved,
  status: memory.status,
});

const findMemoryConflictForDraft = Effect.fnUntraced(function* (input: { profileId: string; draft: ResolvedChatMemoryDraft; excludeMemoryIds?: string[] }) {
  const existingMemories = yield* listMemories(input.profileId, { type: input.draft.type, status: "active" });
  return detectMemoryConflict({ draft: input.draft, existingMemories: existingMemories.map(toComparableMemory), excludeMemoryIds: input.excludeMemoryIds });
});

const ensureStoredMemory = (memoryId: string) =>
  getMemory(memoryId).pipe(Effect.flatMap((memory) => (memory ? Effect.succeed(memory) : failNotFound("memory", memoryId, `Memory ${memoryId} not found.`))));

const createOrReuseMemoryConflict = Effect.fnUntraced(function* (
  context: ServerToolContext,
  input: {
    operation: "save" | "update";
    kind: MemoryConflictKind;
    reason: string;
    existingMemoryId: string;
    subjectMemoryId?: string | null;
    draft: ResolvedChatMemoryDraft;
  }
) {
  const proposedMemory = {
    content: input.draft.content,
    type: input.draft.type,
    keywords: input.draft.keywords,
    importance: input.draft.importance,
    unresolved: input.draft.unresolved,
    status: input.draft.status,
    memoryClass: input.draft.memoryClass,
  };
  const existingConflict = yield* findMatchingOpenMemoryConflict({
    profileId: context.profileId,
    operation: input.operation,
    existingMemoryId: input.existingMemoryId,
    subjectMemoryId: input.subjectMemoryId ?? null,
    proposedMemory,
  });
  if (existingConflict) {
    return existingConflict;
  }
  return yield* createMemoryConflict({
    profileId: context.profileId,
    conversationId: context.conversationId,
    turnId: context.turnId,
    operation: input.operation,
    kind: input.kind,
    reason: input.reason,
    existingMemoryId: input.existingMemoryId,
    subjectMemoryId: input.subjectMemoryId ?? null,
    proposedMemory,
  });
});

const buildMemoryConflictView = Effect.fnUntraced(function* (conflict: StoredMemoryConflict) {
  if (!conflict.proposedMemory) {
    return yield* failNotFound("memoryConflict", conflict.id, `Memory conflict ${conflict.id} is missing proposedMemory.`);
  }
  return {
    id: conflict.id,
    status: conflict.status,
    operation: conflict.operation,
    kind: conflict.kind,
    reason: conflict.reason,
    existingMemory: yield* ensureStoredMemory(conflict.existingMemoryId),
    subjectMemory: conflict.subjectMemoryId ? yield* ensureStoredMemory(conflict.subjectMemoryId) : null,
    proposedMemory: conflict.proposedMemory,
    createdAt: conflict.createdAt,
    resolvedAt: conflict.resolvedAt,
  };
});

const draftFields = (draft: ResolvedChatMemoryDraft) => ({
  content: draft.content,
  type: draft.type,
  keywords: draft.keywords,
  importance: draft.importance,
  unresolved: draft.unresolved,
  status: draft.status,
  memoryClass: draft.memoryClass,
});

const updateMemoryOrFail = (memoryId: string, patch: Parameters<typeof updateMemory>[1], message: string) =>
  updateMemory(memoryId, patch).pipe(Effect.flatMap((memory) => (memory ? Effect.succeed(memory) : failNotFound("memory", memoryId, message))));

const syncForMemory = (context: ServerToolContext, memory: { id: string; content: string; status: "active" | "done" | "superseded" | "archived" }) =>
  syncMemoryEmbedding({ embeddingConfig: context.embeddingConfig, memoryId: memory.id, content: memory.content, status: memory.status });

const createSaveMemoryTool = (context: ServerToolContext) =>
  defineTool(
    context,
    saveMemoryDef,
    Effect.fnUntraced(function* (input) {
      const draft = resolveChatMemoryDraft({ ...input, keywords: input.keywords ? [...input.keywords] : undefined });
      const detection = yield* findMemoryConflictForDraft({ profileId: context.profileId, draft });
      if (detection.duplicateMemory) {
        return {
          saved: false,
          memory: yield* getMemory(detection.duplicateMemory.id),
          duplicateOfMemoryId: detection.duplicateMemory.id,
          conflict: null,
          note: "A matching active memory already exists.",
        };
      }
      if (detection.conflict) {
        const conflict = yield* createOrReuseMemoryConflict(context, {
          operation: "save",
          kind: detection.conflict.kind,
          reason: detection.conflict.reason,
          existingMemoryId: detection.conflict.memoryId,
          draft,
        });
        yield* appendToolEvent(context, "tool.save_memory.conflict", {
          conflictId: conflict.id,
          existingMemoryId: detection.conflict.memoryId,
          type: draft.type,
        });
        return {
          saved: false,
          memory: null,
          conflict: yield* buildMemoryConflictView(conflict),
          note: "A similar active memory already exists and needs resolution.",
        };
      }
      const memory = yield* createMemory(context.profileId, {
        ...draftFields(draft),
        sourceStartTs: null,
        sourceEndTs: null,
        conversationId: context.conversationId,
        sourceKind: "chat_tool",
      });
      yield* syncForMemory(context, memory);
      yield* appendToolEvent(context, "tool.save_memory", { memoryId: memory.id, type: memory.type, unresolved: memory.unresolved });
      return { saved: true, memory, note: `Saved ${memory.type} memory.` };
    })
  );

const createUpdateMemoryTool = (context: ServerToolContext) =>
  defineTool(
    context,
    updateMemoryDef,
    Effect.fnUntraced(function* (input) {
      const existing = yield* getMemory(input.memoryId);
      if (!existing || existing.profileId !== context.profileId) {
        return yield* failNotFound("memory", input.memoryId, `Memory ${input.memoryId} not found.`);
      }
      const draft = resolveChatMemoryDraft({
        content: input.content ?? existing.content,
        type: input.type ?? existing.type,
        keywords: input.keywords ? [...input.keywords] : [...existing.keywords],
        importance: input.importance ?? existing.importance,
        unresolved: input.unresolved ?? existing.unresolved,
        status: input.status ?? existing.status,
        memoryClass: existing.memoryClass,
      });
      const hasChanges =
        draft.content !== existing.content ||
        draft.type !== existing.type ||
        draft.status !== existing.status ||
        draft.unresolved !== existing.unresolved ||
        draft.importance !== existing.importance ||
        draft.keywords.join("\u0000") !== existing.keywords.join("\u0000");
      if (!hasChanges) {
        return { updated: true, memory: existing, conflict: null, note: "No changes were needed." };
      }
      const detection = yield* findMemoryConflictForDraft({ profileId: context.profileId, draft, excludeMemoryIds: [existing.id] });
      const duplicateTargetId = detection.duplicateMemory?.id ?? detection.conflict?.memoryId ?? null;
      if (duplicateTargetId) {
        const conflict = yield* createOrReuseMemoryConflict(context, {
          operation: "update",
          kind: detection.conflict?.kind ?? (draft.type === "task" ? "task_overlap" : "semantic_overlap"),
          reason: detection.conflict?.reason ?? "The proposed update would duplicate another active memory and needs resolution.",
          existingMemoryId: duplicateTargetId,
          subjectMemoryId: existing.id,
          draft,
        });
        yield* appendToolEvent(context, "tool.update_memory.conflict", {
          conflictId: conflict.id,
          memoryId: existing.id,
          existingMemoryId: duplicateTargetId,
          type: draft.type,
        });
        return {
          updated: false,
          memory: null,
          conflict: yield* buildMemoryConflictView(conflict),
          note: "The proposed update conflicts with another active memory.",
        };
      }
      const memory = yield* updateMemoryOrFail(existing.id, draftFields(draft), `Memory ${existing.id} disappeared during update.`);
      yield* syncForMemory(context, memory);
      yield* appendToolEvent(context, "tool.update_memory", { memoryId: memory.id, type: memory.type, status: memory.status });
      return { updated: true, memory, note: `Updated memory ${memory.id}.` };
    })
  );

const createResolveMemoryConflictTool = (context: ServerToolContext) =>
  defineTool(
    context,
    resolveMemoryConflictDef,
    Effect.fnUntraced(function* (input) {
      const conflict = yield* getMemoryConflict(input.conflictId);
      if (!conflict || conflict.profileId !== context.profileId) {
        return yield* failNotFound("memoryConflict", input.conflictId, `Memory conflict ${input.conflictId} not found.`);
      }
      if (!conflict.proposedMemory) {
        return yield* failNotFound("memoryConflict", input.conflictId, `Memory conflict ${input.conflictId} is missing proposed memory data.`);
      }
      if (conflict.status !== "open") {
        return {
          resolved: true,
          action: input.action,
          conflict: yield* buildMemoryConflictView(conflict),
          memory: conflict.subjectMemoryId ? yield* getMemory(conflict.subjectMemoryId) : yield* getMemory(conflict.existingMemoryId),
          archivedMemoryIds: [],
          note: "Conflict was already closed.",
        };
      }
      const existingMemory = yield* getMemory(conflict.existingMemoryId);
      const subjectMemory = conflict.subjectMemoryId ? yield* getMemory(conflict.subjectMemoryId) : null;
      if (!existingMemory) {
        return yield* failNotFound("memory", conflict.existingMemoryId, `Existing memory ${conflict.existingMemoryId} not found.`);
      }
      const proposed = conflict.proposedMemory;
      const draft = resolveChatMemoryDraft({
        ...proposed,
        content: input.content ?? proposed.content,
        keywords: input.keywords ? [...input.keywords] : [...proposed.keywords],
        importance: input.importance ?? proposed.importance,
        unresolved: input.unresolved ?? proposed.unresolved,
      });
      const archivedMemoryIds: string[] = [];
      let memory = subjectMemory ?? existingMemory;
      const message = (id: string) => `Memory ${id} disappeared during conflict resolution.`;
      const archive = (memoryId: string) =>
        Effect.gen(function* () {
          const archived = yield* updateMemoryOrFail(memoryId, { status: "superseded", unresolved: false }, message(memoryId));
          yield* syncForMemory(context, archived);
          archivedMemoryIds.push(archived.id);
        });
      const updateDraft = (memoryId: string) => updateMemoryOrFail(memoryId, { ...draftFields(draft), sourceKind: "conflict_resolution" }, message(memoryId));
      if (input.action === "replace_existing" || input.action === "merge_memories") {
        memory = yield* updateDraft((subjectMemory ?? existingMemory).id);
        if (subjectMemory && existingMemory.id !== subjectMemory.id) {
          yield* archive(existingMemory.id);
        }
      }
      if (input.action === "create_separate_memory") {
        memory = subjectMemory
          ? yield* updateDraft(subjectMemory.id)
          : yield* createMemory(context.profileId, {
              ...draftFields(draft),
              sourceStartTs: null,
              sourceEndTs: null,
              conversationId: context.conversationId,
              sourceKind: "conflict_resolution",
            });
      }
      if (input.action !== "keep_existing" && input.action !== "cancel") {
        yield* syncForMemory(context, memory);
      }
      const closedConflict = yield* updateMemoryConflict(conflict.id, {
        status: input.action === "cancel" ? "cancelled" : "resolved",
        resolvedAt: new Date().toISOString(),
        resolution: { action: input.action, memoryId: memory.id, archivedMemoryIds, turnId: context.turnId },
      });
      if (!closedConflict) {
        return yield* failNotFound("memoryConflict", conflict.id, `Memory conflict ${conflict.id} disappeared during resolution.`);
      }
      yield* appendToolEvent(context, "tool.resolve_memory_conflict", {
        conflictId: conflict.id,
        action: input.action,
        memoryId: memory.id,
        archivedMemoryIds,
      });
      return {
        resolved: true,
        action: input.action,
        conflict: yield* buildMemoryConflictView(closedConflict),
        memory,
        archivedMemoryIds,
        note: input.action === "cancel" ? "Cancelled the pending memory conflict without changing stored memories." : "Resolved memory conflict.",
      };
    })
  );

const createMarkTaskDoneTool = (context: ServerToolContext) =>
  defineTool(
    context,
    markTaskDoneDef,
    Effect.fnUntraced(function* (input) {
      const existing = yield* getMemory(input.memoryId);
      if (!existing || existing.profileId !== context.profileId) {
        return yield* failNotFound("memory", input.memoryId, `Memory ${input.memoryId} not found.`);
      }
      if (existing.type !== "task") {
        return yield* failNotFound("memory", input.memoryId, "mark_task_done can only be used with task memories.");
      }
      if (existing.status === "done" && !existing.unresolved) {
        return { completed: true, task: existing, note: "Task was already marked done." };
      }
      const task = yield* updateMemoryOrFail(existing.id, { unresolved: false, status: "done" }, `Task memory ${existing.id} disappeared during update.`);
      yield* syncForMemory(context, task);
      yield* appendToolEvent(context, "tool.mark_task_done", { memoryId: task.id, resolutionNote: input.resolutionNote ?? null });
      return { completed: true, task, note: input.resolutionNote ?? "Marked task memory as done." };
    })
  );

const createRecallMemoryTool = (context: ServerToolContext) =>
  defineTool(
    context,
    recallMemoryDef,
    Effect.fnUntraced(function* (input) {
      const keywords = input.keywords && input.keywords.length > 0 ? input.keywords : extractMemoryKeywords(input.query).slice(0, 6);
      if (!context.embeddingConfig) {
        return { recalled: false, query: input.query, keywords, memories: [], error: "Memory embedding provider not configured." };
      }
      const memories = yield* recallMemories({
        profileId: context.profileId,
        query: input.query,
        queryKeywords: [...keywords],
        embeddingConfig: context.embeddingConfig,
        limit: input.limit,
      });
      return { recalled: memories.length > 0, query: input.query, keywords, memories };
    })
  );

export {
  buildMemoryConflictView,
  createMarkTaskDoneTool,
  createOrReuseMemoryConflict,
  createRecallMemoryTool,
  createResolveMemoryConflictTool,
  createSaveMemoryTool,
  createUpdateMemoryTool,
  findMemoryConflictForDraft,
  resolveChatMemoryDraft,
};
