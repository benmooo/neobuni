import { extractPageDef, fetchPageDef, savePageToKnowledgeDef, searchWebDef, summarizePageDef } from "@neobuni/contracts";
import { Effect } from "effect";

import { WebSearchService } from "../integrations/web/provider";
import { extractWebPage } from "../web/extract-web-page";
import { saveWebPageToKnowledge } from "../web/save-web-page-to-knowledge";
import { summarizeWebPage } from "../web/summarize-web-page";
import { appendToolEvent, defineTool } from "./execute-tool";
import type { ServerToolContext } from "./types";

const normalizeSearchQuery = (input: { query: string; domain?: string }) => (input.domain ? `${input.query} site:${input.domain}` : input.query);

const requireWebProvider = (context: ServerToolContext) =>
  Effect.gen(function* () {
    const web = yield* WebSearchService;
    const provider = yield* web.requireProvider(context.profileId);
    return { web, provider };
  });

const fetchPageForTool = (context: ServerToolContext, url: string) =>
  Effect.gen(function* () {
    const { web, provider } = yield* requireWebProvider(context);
    return yield* web.fetchPage({ provider, signal: context.abortSignal, url });
  });

const createFetchPageTool = (context: ServerToolContext) =>
  defineTool(
    context,
    fetchPageDef,
    Effect.fnUntraced(function* (input) {
      const result = yield* fetchPageForTool(context, input.url);
      yield* appendToolEvent(context, "tool.fetch_page", { provider: result.provider, url: input.url });
      return result;
    })
  );

const createSearchWebTool = (context: ServerToolContext) =>
  defineTool(
    context,
    searchWebDef,
    Effect.fnUntraced(function* (input) {
      const { web, provider } = yield* requireWebProvider(context);
      const result = yield* web.search({ count: input.limit, provider, query: normalizeSearchQuery(input), signal: context.abortSignal });
      yield* appendToolEvent(context, "tool.search_web", { provider: result.provider, query: result.query, count: result.items.length });
      return { provider: result.provider, query: result.query, count: result.items.length, items: result.items };
    })
  );

const createExtractPageTool = (context: ServerToolContext) =>
  defineTool(
    context,
    extractPageDef,
    Effect.fnUntraced(function* (input) {
      const page = yield* fetchPageForTool(context, input.url);
      const extracted = yield* extractWebPage({
        profileId: context.profileId,
        document: page.document,
        instruction: input.instruction,
        schema: input.schema,
        signal: context.abortSignal,
      });
      yield* appendToolEvent(context, "tool.extract_page", { provider: page.provider, url: input.url });
      return { provider: page.provider, document: page.document, data: extracted.data, generatedSchema: extracted.generatedSchema };
    })
  );

const createSummarizePageTool = (context: ServerToolContext) =>
  defineTool(
    context,
    summarizePageDef,
    Effect.fnUntraced(function* (input) {
      const page = yield* fetchPageForTool(context, input.url);
      const summary = yield* summarizeWebPage({
        profileId: context.profileId,
        document: page.document,
        goal: input.goal,
        length: input.length,
        signal: context.abortSignal,
      });
      yield* appendToolEvent(context, "tool.summarize_page", { provider: page.provider, url: input.url, length: input.length });
      return {
        document: {
          url: page.document.url,
          finalUrl: page.document.finalUrl,
          title: page.document.title,
          siteName: page.document.siteName,
          publishedAt: page.document.publishedAt,
        },
        summary: summary.summary,
        notes: summary.notes,
      };
    })
  );

const createSavePageToKnowledgeTool = (context: ServerToolContext) =>
  defineTool(
    context,
    savePageToKnowledgeDef,
    Effect.fnUntraced(function* (input) {
      const page = yield* fetchPageForTool(context, input.url);
      const data = yield* saveWebPageToKnowledge({
        profileId: context.profileId,
        url: input.url,
        title: input.title,
        trustLevel: input.trustLevel,
        document: page.document,
      });
      yield* appendToolEvent(context, "tool.save_page_to_knowledge", {
        provider: page.provider,
        url: input.url,
        documentId: data.documentId,
        created: data.created,
      });
      return {
        saved: true,
        documentId: data.documentId,
        created: data.created,
        chunkCount: data.chunkCount,
        factCount: data.factCount,
        sourceUri: page.document.finalUrl,
        note: data.created ? "Saved page to knowledge." : "Matching page already exists in knowledge.",
      };
    })
  );

export { createExtractPageTool, createFetchPageTool, createSavePageToKnowledgeTool, createSearchWebTool, createSummarizePageTool, normalizeSearchQuery };
