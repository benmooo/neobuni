import { listKnowledgeDef, searchKnowledgeDef } from "@neobuni/contracts";
import { extractMemoryKeywords } from "@neobuni/core";
import { listKnowledgeDocumentsVisible } from "@neobuni/db";
import { Effect } from "effect";

import { searchKnowledge } from "../memory/knowledge-store";
import { appendToolEvent, defineTool } from "./execute-tool";
import type { ServerToolContext } from "./types";

const createSearchKnowledgeTool = (context: ServerToolContext) =>
  defineTool(
    context,
    searchKnowledgeDef,
    Effect.fnUntraced(function* (input) {
      const result = yield* searchKnowledge({
        documentTitle: input.documentTitle,
        embeddingConfig: context.embeddingConfig,
        keywords: extractMemoryKeywords(input.query).slice(0, 8),
        limit: input.limit,
        profileId: context.profileId,
        query: input.query,
      });
      yield* appendToolEvent(context, "tool.search_knowledge", { query: input.query, count: result.items.length, documentTitle: input.documentTitle ?? null });
      return {
        query: input.query,
        count: result.items.length,
        items: result.items.map((item) => ({
          chapter: item.chapter,
          chunkId: item.chunkId,
          chunkIndex: item.chunkIndex,
          documentId: item.documentId,
          documentTitle: item.documentTitle,
          locator: item.locator,
          page: item.page,
          pageEnd: item.pageEnd,
          score: item.score,
          text: item.text,
        })),
      };
    })
  );

const createListKnowledgeTool = (context: ServerToolContext) =>
  defineTool(
    context,
    listKnowledgeDef,
    Effect.fnUntraced(function* (input) {
      const documents = yield* listKnowledgeDocumentsVisible(context.profileId);
      const visible = documents.slice(0, input.limit).map((document) => ({
        chunkCount: document.chunkCount,
        id: document.id,
        sourceType: document.sourceType,
        title: document.title,
        trustLevel: document.trustLevel,
        updatedAt: document.updatedAt,
      }));
      yield* appendToolEvent(context, "tool.list_knowledge", { count: visible.length });
      return { count: visible.length, documents: visible };
    })
  );

export { createListKnowledgeTool, createSearchKnowledgeTool };
