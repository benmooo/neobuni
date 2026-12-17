import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";

import * as m from "./send-feishu-message";
export const listFeishuTargetsInputSchema = Schema.Struct({});
export const listFeishuTargetsOutputSchema = Schema.Struct({
  count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  items: Schema.Array(
    Schema.Struct({
      alias: Schema.Trim.check(Schema.isMinLength(1)),
      label: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
      receiveIdType: m.feishuReceiveIdTypeSchema,
      receiveIdPreview: Schema.Trim.check(Schema.isMinLength(1)),
    })
  ),
});
export const listFeishuTargetsDef = toolDefinition({
  name: "list_feishu_targets",
  description: "List configured Feishu target aliases that Buni can send messages to through the current Feishu integration.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(listFeishuTargetsInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(listFeishuTargetsOutputSchema)),
});
export type ListFeishuTargetsOutput = typeof listFeishuTargetsOutputSchema.Type;
