import * as k from "./schema-kit";
import * as m from "./send-feishu-message";
export const listFeishuDeliveryLogsInputSchema = k.struct({
  limit: k.opt(k.int(1, 100)),
  targetAlias: k.opt(k.t(120)),
});
export const listFeishuDeliveryLogsOutputSchema = k.struct({
  count: k.int(0),
  items: k.list(
    k.struct({
      sentAt: k.iso,
      eventType: k.t(),
      targetAlias: k.nul(k.t()),
      receiveIdType: m.feishuReceiveIdTypeSchema,
      receiveIdPreview: k.t(),
      messageId: k.nul(k.t()),
      preview: k.t(),
      conversationId: k.nul(k.t()),
      turnId: k.nul(k.t()),
    })
  ),
});
export const listFeishuDeliveryLogsDef = k.tool({
  name: "list_feishu_delivery_logs",
  description: "List recent Feishu delivery events emitted by Buni tools so delivery history can be inspected from chat.",
  inputSchema: listFeishuDeliveryLogsInputSchema,
  outputSchema: listFeishuDeliveryLogsOutputSchema,
});
export type ListFeishuDeliveryLogsInput = k.Infer<typeof listFeishuDeliveryLogsInputSchema>;
export type ListFeishuDeliveryLogsOutput = k.Infer<typeof listFeishuDeliveryLogsOutputSchema>;
