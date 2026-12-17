import * as k from "./schema-kit";
export const sendChatMessageInputSchema = k.struct({
  conversationId: k.t(),
  message: k.t(20_000),
});
export const sendChatMessageOutputSchema = k.struct({
  delivered: k.bool,
  messageId: k.t(),
  conversationId: k.t(),
  preview: k.t(),
});
export const sendChatMessageDef = k.tool({
  name: "send_chat_message",
  description:
    "Send a plain chat message into one of the user's existing conversations. Use this for scheduled background tasks that should post a result back into chat.",
  inputSchema: sendChatMessageInputSchema,
  outputSchema: sendChatMessageOutputSchema,
});
