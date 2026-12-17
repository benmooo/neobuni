import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";

export const sendChatMessageInputSchema = Schema.Struct({
  conversationId: Schema.Trim.check(Schema.isMinLength(1)),
  message: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(20_000)),
});
export const sendChatMessageOutputSchema = Schema.Struct({
  delivered: Schema.Boolean,
  messageId: Schema.Trim.check(Schema.isMinLength(1)),
  conversationId: Schema.Trim.check(Schema.isMinLength(1)),
  preview: Schema.Trim.check(Schema.isMinLength(1)),
});
export const sendChatMessageDef = toolDefinition({
  name: "send_chat_message",
  description:
    "Send a plain chat message into one of the user's existing conversations. Use this for scheduled background tasks that should post a result back into chat.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(sendChatMessageInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(sendChatMessageOutputSchema)),
});
