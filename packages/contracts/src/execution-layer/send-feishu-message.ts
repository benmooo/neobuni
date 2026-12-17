import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";

export const feishuReceiveIdTypeSchema = Schema.Literals(["chat_id", "open_id", "user_id", "union_id", "email"]);
export const feishuCardPayloadSchema = Schema.Record(Schema.String, Schema.Unknown);
export const feishuMessagePayloadSchema = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("text"),
    text: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(20_000)),
  }),
  Schema.Struct({
    type: Schema.Literal("card"),
    card: feishuCardPayloadSchema,
    fallbackText: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(20_000)),
  }),
]);
export const sendFeishuMessageInputSchema = Schema.Struct({
  targetAlias: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120))),
  receiveIdType: Schema.optional(feishuReceiveIdTypeSchema),
  receiveId: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(300))),
  message: feishuMessagePayloadSchema,
}).check(
  Schema.makeFilter((value) => {
    if (value.targetAlias) {
      return;
    }
    const problems: { path: PropertyKey[]; issue: string }[] = [];
    if (!value.receiveIdType) {
      problems.push({
        path: ["receiveIdType"],
        issue: "receiveIdType is required when targetAlias is not provided.",
      });
    }
    if (!value.receiveId) {
      problems.push({
        path: ["receiveId"],
        issue: "receiveId is required when targetAlias is not provided.",
      });
    }
    return problems.length > 0 ? problems : undefined;
  })
);
export const sendFeishuMessageOutputSchema = Schema.Struct({
  delivered: Schema.Boolean,
  messageId: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
  target: Schema.Struct({
    alias: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
    receiveIdType: feishuReceiveIdTypeSchema,
    receiveId: Schema.Trim.check(Schema.isMinLength(1)),
  }),
  messageType: Schema.Literals(["text", "card"]),
  preview: Schema.Trim.check(Schema.isMinLength(1)),
});
export const sendFeishuMessageDef = toolDefinition({
  name: "send_feishu_message",
  description:
    "Send a text or interactive card message to a Feishu chat or user through the configured Feishu bot/app integration. Use targetAlias when available, or pass an explicit receiveIdType plus receiveId.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(sendFeishuMessageInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(sendFeishuMessageOutputSchema)),
});
export type FeishuReceiveIdType = typeof feishuReceiveIdTypeSchema.Type;
export type FeishuMessagePayload = typeof feishuMessagePayloadSchema.Type;
export type SendFeishuMessageInput = typeof sendFeishuMessageInputSchema.Type;
export type SendFeishuMessageOutput = typeof sendFeishuMessageOutputSchema.Type;
