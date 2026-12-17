import * as k from "./schema-kit";
export const feishuReceiveIdTypeSchema = k.csv("chat_id,open_id,user_id,union_id,email");
export const feishuCardPayloadSchema = k.std(k.dict);
export const feishuMessagePayloadSchema = k.std(
  k.union([
    k.struct({
      type: k.literal("text"),
      text: k.t(20_000),
    }),
    k.struct({
      type: k.literal("card"),
      card: feishuCardPayloadSchema,
      fallbackText: k.t(20_000),
    }),
  ])
);
export const sendFeishuMessageInputSchema = k.issues(
  {
    targetAlias: k.opt(k.t(120)),
    receiveIdType: k.opt(feishuReceiveIdTypeSchema),
    receiveId: k.opt(k.t(300)),
    message: feishuMessagePayloadSchema,
  },
  (value) => {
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
  }
);
export const sendFeishuMessageOutputSchema = k.struct({
  delivered: k.bool,
  messageId: k.nul(k.t()),
  target: k.struct({
    alias: k.nul(k.t()),
    receiveIdType: feishuReceiveIdTypeSchema,
    receiveId: k.t(),
  }),
  messageType: k.csv("text,card"),
  preview: k.t(),
});
export const sendFeishuMessageDef = k.tool({
  name: "send_feishu_message",
  description:
    "Send a text or interactive card message to a Feishu chat or user through the configured Feishu bot/app integration. Use targetAlias when available, or pass an explicit receiveIdType plus receiveId.",
  inputSchema: sendFeishuMessageInputSchema,
  outputSchema: sendFeishuMessageOutputSchema,
});
export type FeishuReceiveIdType = k.Infer<typeof feishuReceiveIdTypeSchema>;
export type FeishuMessagePayload = k.Infer<typeof feishuMessagePayloadSchema>;
export type SendFeishuMessageInput = k.Infer<typeof sendFeishuMessageInputSchema>;
export type SendFeishuMessageOutput = k.Infer<typeof sendFeishuMessageOutputSchema>;
