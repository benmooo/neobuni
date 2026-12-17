import * as k from "./schema-kit";
export const qqTargetTypeSchema = k.csv("group_openid,user_openid");
export const qqMessagePayloadSchema = k.struct({
  type: k.literal("text"),
  text: k.t(20_000),
});
export const sendQqMessageInputSchema = k.issues(
  {
    targetAlias: k.opt(k.t(120)),
    targetType: k.opt(qqTargetTypeSchema),
    targetId: k.opt(k.t(300)),
    message: qqMessagePayloadSchema,
    eventId: k.opt(k.t(300)),
    msgId: k.opt(k.t(300)),
    msgSeq: k.opt(k.int(1, 10_000)),
  },
  (value) => {
    const problems: { path: PropertyKey[]; issue: string }[] = [];
    if (value.targetType && !value.targetId) {
      problems.push({
        path: ["targetId"],
        issue: "targetId is required when targetType is provided.",
      });
    }
    if (value.targetId && !value.targetType) {
      problems.push({
        path: ["targetType"],
        issue: "targetType is required when targetId is provided.",
      });
    }
    return problems.length > 0 ? problems : undefined;
  }
);
export const sendQqMessageOutputSchema = k.struct({
  delivered: k.bool,
  messageId: k.nul(k.t()),
  target: k.struct({
    alias: k.nul(k.t()),
    targetType: qqTargetTypeSchema,
    targetId: k.t(),
  }),
  deliveryMode: k.csv("active,passive"),
  messageType: k.csv("text"),
  preview: k.t(),
});
export const sendQqMessageDef = k.tool({
  name: "send_qq_message",
  description:
    "Send a text message to a QQ single chat or QQ group through the configured QQ bot integration. Use targetAlias when available, or pass an explicit targetType plus targetId. eventId/msgId/msgSeq can be provided for passive reply delivery.",
  inputSchema: sendQqMessageInputSchema,
  outputSchema: sendQqMessageOutputSchema,
});
export type QqMessagePayload = k.Infer<typeof qqMessagePayloadSchema>;
export type QqTargetType = k.Infer<typeof qqTargetTypeSchema>;
export type SendQqMessageInput = k.Infer<typeof sendQqMessageInputSchema>;
export type SendQqMessageOutput = k.Infer<typeof sendQqMessageOutputSchema>;
