import { boundedString, messageCreateSchema, messageUpdateSchema, Schema, standardSchema } from "@neobuni/contracts";
import { appendEvent, createMessage, deleteMessage, getConversation, listMessages, updateMessage } from "@neobuni/db";
import { Effect } from "effect";

import { procedureWithInput, requireOwned, routesFor } from "./shared";

const messagesRoute = routesFor(["Messages"]);
const conversationInput = standardSchema(Schema.Struct({ conversationId: boundedString({ min: 1 }) }));
const messageInput = standardSchema(Schema.Struct({ ...conversationInput.fields, messageId: boundedString({ min: 1 }) }));
const messageCreateInput = standardSchema(Schema.Struct({ ...conversationInput.fields, ...messageCreateSchema.fields }));
const messageUpdateInput = standardSchema(Schema.Struct({ ...messageInput.fields, ...messageUpdateSchema.fields }));
const requireConversation = (profileId: string, conversationId: string) =>
  requireOwned(getConversation(conversationId), profileId, "conversation", conversationId, "Conversation not found");

export const messagesRouter = {
  list: procedureWithInput(
    "messages.list",
    messagesRoute(
      "GET",
      "/conversations/{conversationId}/messages",
      "List conversation messages",
      "Return every message in a conversation owned by the current profile, in transcript order."
    ),
    conversationInput,
    (input, context) => requireConversation(context.profileId, input.conversationId).pipe(Effect.andThen(listMessages(input.conversationId)))
  ),
  create: procedureWithInput(
    "messages.create",
    messagesRoute(
      "POST",
      "/conversations/{conversationId}/messages",
      "Append a message",
      "Append a message to a conversation and record a creation event with its role."
    ),
    messageCreateInput,
    (input, context) => {
      const { conversationId, ...payload } = input;
      return requireConversation(context.profileId, conversationId).pipe(
        Effect.andThen(createMessage(conversationId, payload)),
        Effect.tap((message) => appendEvent(context.profileId, "message.created", { conversationId, messageId: message.id, role: message.role }))
      );
    }
  ),
  update: procedureWithInput(
    "messages.update",
    messagesRoute(
      "PATCH",
      "/conversations/{conversationId}/messages/{messageId}",
      "Update a message",
      "Replace a message's content or metadata and record an update event."
    ),
    messageUpdateInput,
    (input, context) => {
      const { conversationId, messageId, ...payload } = input;
      return requireConversation(context.profileId, conversationId).pipe(
        Effect.andThen(updateMessage(conversationId, messageId, payload)),
        Effect.tap(() => appendEvent(context.profileId, "message.updated", { conversationId, messageId }))
      );
    }
  ),
  remove: procedureWithInput(
    "messages.remove",
    messagesRoute(
      "DELETE",
      "/conversations/{conversationId}/messages/{messageId}",
      "Delete a message",
      "Delete one message from a conversation and record a deletion event."
    ),
    messageInput,
    (input, context) =>
      requireConversation(context.profileId, input.conversationId).pipe(
        Effect.andThen(deleteMessage(input.conversationId, input.messageId)),
        Effect.tap(() => appendEvent(context.profileId, "message.deleted", { conversationId: input.conversationId, messageId: input.messageId }))
      )
  ),
};
