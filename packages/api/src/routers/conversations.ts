import { boundedString, conversationCreateSchema, conversationUpdateSchema, Schema, standardSchema } from "@neobuni/contracts";
import { appendEvent, createConversation, deleteConversation, getConversation, listConversations, updateConversationTitle } from "@neobuni/db";
import { Effect } from "effect";

import { procedure, procedureWithInput, requireOwned, routesFor } from "./shared";

const conversationRoute = routesFor(["Conversations"]);
const conversationIdInput = standardSchema(Schema.Struct({ conversationId: boundedString({ min: 1 }) }));
const conversationRenameInput = standardSchema(Schema.Struct({ ...conversationIdInput.fields, ...conversationUpdateSchema.fields }));
const requireConversation = (profileId: string, conversationId: string) =>
  requireOwned(getConversation(conversationId), profileId, "conversation", conversationId, "Conversation not found");

export const conversationsRouter = {
  list: procedure(
    "conversations.list",
    conversationRoute("GET", "/conversations", "List conversations", "Return every conversation owned by the current profile with its title and model key."),
    (context) => listConversations(context.profileId)
  ),
  get: procedureWithInput(
    "conversations.get",
    conversationRoute(
      "GET",
      "/conversations/{conversationId}",
      "Get a conversation",
      "Return one conversation owned by the current profile, or 404 when it does not exist."
    ),
    conversationIdInput,
    (input, context) => requireConversation(context.profileId, input.conversationId)
  ),
  create: procedureWithInput(
    "conversations.create",
    conversationRoute("POST", "/conversations", "Create a conversation", "Create an empty conversation for the current profile and record a creation event."),
    conversationCreateSchema,
    (input, context) =>
      createConversation(context.profileId, input).pipe(
        Effect.tap((conversation) => appendEvent(context.profileId, "conversation.created", { conversationId: conversation.id, title: conversation.title }))
      )
  ),
  rename: procedureWithInput(
    "conversations.rename",
    conversationRoute(
      "PATCH",
      "/conversations/{conversationId}",
      "Rename a conversation",
      "Replace the conversation title and record a rename event with the new title."
    ),
    conversationRenameInput,
    (input, context) =>
      requireConversation(context.profileId, input.conversationId).pipe(
        Effect.tap(() => updateConversationTitle(input.conversationId, input.title)),
        Effect.tap(() => appendEvent(context.profileId, "conversation.renamed", { conversationId: input.conversationId, title: input.title })),
        Effect.map((existing) => ({ ...existing, title: input.title }))
      )
  ),
  remove: procedureWithInput(
    "conversations.remove",
    conversationRoute(
      "DELETE",
      "/conversations/{conversationId}",
      "Delete a conversation",
      "Delete a conversation owned by the current profile and record a deletion event."
    ),
    conversationIdInput,
    (input, context) =>
      requireConversation(context.profileId, input.conversationId).pipe(
        Effect.tap(() => deleteConversation(input.conversationId)),
        Effect.tap(() => appendEvent(context.profileId, "conversation.deleted", { conversationId: input.conversationId })),
        Effect.as({ id: input.conversationId })
      )
  ),
};
