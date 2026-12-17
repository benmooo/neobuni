import type { EffectRuntime } from "@neobuni/api/context";
import { Auth } from "@neobuni/auth";
import { chatForwardedPropsSchema } from "@neobuni/contracts";
import { getLatestUserText } from "@neobuni/core";
import { getConversation } from "@neobuni/db";
import { chatParamsFromRequest, toServerSentEventsResponse } from "@tanstack/ai";
import { Effect, Option, Schema } from "effect";
import { Hono } from "hono";

import { createChatTurnStream } from "../runtime/create-chat-turn-stream";
import { serverRuntimeFacade } from "../runtime/server-runtime";

const createChatRoutes = (deps: { runtime?: EffectRuntime } = {}): Hono => {
  const runtime = deps.runtime ?? serverRuntimeFacade;
  return new Hono().post("/stream", async (c) => {
    let params: Awaited<ReturnType<typeof chatParamsFromRequest>>;
    try {
      params = await chatParamsFromRequest(c.req.raw);
    } catch (error) {
      if (error instanceof Response) {
        return error;
      }
      throw error;
    }

    const program = Effect.gen(function* () {
      const auth = yield* Auth;
      const { profileId } = yield* auth.requireActiveProfile(c.req.raw);
      const forwarded = Schema.decodeUnknownOption(chatForwardedPropsSchema)(params.forwardedProps);
      if (Option.isNone(forwarded)) {
        return c.json({ error: "Invalid chat forwardedProps" }, 400);
      }
      const forwardedProps = forwarded.value;
      const conversationId = forwardedProps.conversationId?.trim() ?? params.threadId.trim();
      const clientTimezone = forwardedProps.timezone?.trim() ?? null;
      const latestUserText = getLatestUserText(
        params.messages as Array<{
          role: string;
          content?: string | null;
        }>
      );
      if (!conversationId) {
        return c.json({ error: "conversationId is required" }, 400);
      }
      if (!latestUserText) {
        return c.json({ error: "No user input provided" }, 400);
      }
      const conversation = yield* getConversation(conversationId);
      if (!conversation || conversation.profileId !== profileId) {
        return c.json({ error: "Conversation not found" }, 404);
      }
      const abortController = new AbortController();
      const abortError = new Error("client_request_aborted");
      abortError.name = "ClientRequestAbort";
      const abortReason = c.req.raw.signal.reason ?? abortError;
      if (c.req.raw.signal.aborted) {
        abortController.abort(abortReason);
      } else {
        c.req.raw.signal.addEventListener("abort", () => abortController.abort(abortReason), { once: true });
      }
      const stream = yield* createChatTurnStream({
        profileId,
        abortController,
        conversationId,
        threadId: params.threadId,
        clientTimezone,
        latestUserText,
        clientTools: params.tools,
      });
      return toServerSentEventsResponse(stream, {
        status: 200,
        abortController,
        headers: { "Cache-Control": "no-cache, no-transform" },
      });
    });

    return runtime.runPromise(program);
  });
};

const chatRoutes = createChatRoutes();

export { chatRoutes, createChatRoutes };
