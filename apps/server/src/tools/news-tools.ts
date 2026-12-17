import { getNewsBriefDef, getNewsHeadlinesDef, listNewsBriefsDef, listNewsSourcesDef, resolveNewsSourceDef, searchNewsSourcesDef } from "@neobuni/contracts";
import { Effect } from "effect";

import { NewsService } from "../integrations/news/newsnow";
import { listAllNewsSources, listNewsBriefs, resolveNewsSourceQuery, searchNewsSources } from "../integrations/news/newsnow-catalog";
import { appendToolEvent, defineTool } from "./execute-tool";
import type { ServerToolContext } from "./types";

const createListNewsBriefsTool = (context: ServerToolContext) =>
  defineTool(context, listNewsBriefsDef, () =>
    Effect.sync(() => {
      const items = listNewsBriefs();
      return { count: items.length, items };
    })
  );

const createListNewsSourcesTool = (context: ServerToolContext) =>
  defineTool(context, listNewsSourcesDef, () =>
    Effect.sync(() => {
      const items = listAllNewsSources();
      return { count: items.length, items };
    })
  );

const createSearchNewsSourcesTool = (context: ServerToolContext) =>
  defineTool(context, searchNewsSourcesDef, (input) =>
    Effect.sync(() => {
      const items = searchNewsSources(input);
      return { count: items.length, items };
    })
  );

const createResolveNewsSourceTool = (context: ServerToolContext) =>
  defineTool(
    context,
    resolveNewsSourceDef,
    Effect.fnUntraced(function* (input) {
      const result = resolveNewsSourceQuery(input);
      yield* appendToolEvent(context, "tool.resolve_news_source", {
        query: result.query,
        status: result.status,
        resolvedSourceId: result.resolvedSourceId,
        count: result.count,
      });
      return result;
    })
  );

const createGetNewsBriefTool = (context: ServerToolContext) =>
  defineTool(
    context,
    getNewsBriefDef,
    Effect.fnUntraced(function* (input) {
      const news = yield* NewsService;
      const result = yield* news.getNewsBrief({
        briefId: input.briefId,
        countPerSource: input.countPerSource,
        maxItems: input.maxItems,
        signal: context.abortSignal,
      });
      yield* appendToolEvent(context, "tool.get_news_brief", {
        briefId: result.briefId,
        count: result.count,
        sourceCount: result.sourceCount,
        noteCount: result.notes.length,
      });
      return result;
    })
  );

const createGetNewsHeadlinesTool = (context: ServerToolContext) =>
  defineTool(
    context,
    getNewsHeadlinesDef,
    Effect.fnUntraced(function* (input) {
      const news = yield* NewsService;
      const result = yield* news.fetchSource({ sourceId: input.sourceId, count: input.count, signal: context.abortSignal });
      yield* appendToolEvent(context, "tool.get_news_headlines", { sourceId: result.sourceId, count: result.items.length });
      return {
        provider: result.provider,
        sourceId: result.sourceId,
        sourceName: result.sourceName,
        updatedTime: result.updatedTime,
        count: result.items.length,
        items: result.items,
      };
    })
  );

export {
  createGetNewsBriefTool,
  createGetNewsHeadlinesTool,
  createListNewsBriefsTool,
  createListNewsSourcesTool,
  createResolveNewsSourceTool,
  createSearchNewsSourcesTool,
};
