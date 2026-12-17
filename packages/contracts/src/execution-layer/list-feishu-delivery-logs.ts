import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";
import { isoDateTimeSchema } from "../platform/common/base";

import * as m from "./send-feishu-message";
export const listFeishuDeliveryLogsInputSchema = Schema.Struct({
  limit: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(100))),
  targetAlias: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120))),
});
export const listFeishuDeliveryLogsOutputSchema = Schema.Struct({
  count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  items: Schema.Array(
    Schema.Struct({
      sentAt: isoDateTimeSchema,
      eventType: Schema.Trim.check(Schema.isMinLength(1)),
      targetAlias: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
      receiveIdType: m.feishuReceiveIdTypeSchema,
      receiveIdPreview: Schema.Trim.check(Schema.isMinLength(1)),
      messageId: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
      preview: Schema.Trim.check(Schema.isMinLength(1)),
      conversationId: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
      turnId: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
    })
  ),
});
export const listFeishuDeliveryLogsDef = toolDefinition({
  name: "list_feishu_delivery_logs",
  description: "List recent Feishu delivery events emitted by Buni tools so delivery history can be inspected from chat.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(listFeishuDeliveryLogsInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(listFeishuDeliveryLogsOutputSchema)),
});
export type ListFeishuDeliveryLogsInput = typeof listFeishuDeliveryLogsInputSchema.Type;
export type ListFeishuDeliveryLogsOutput = typeof listFeishuDeliveryLogsOutputSchema.Type;
