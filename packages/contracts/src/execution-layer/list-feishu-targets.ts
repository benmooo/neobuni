import * as k from "./schema-kit";
import * as m from "./send-feishu-message";
export const listFeishuTargetsInputSchema = k.struct({});
export const listFeishuTargetsOutputSchema = k.struct({
  count: k.int(0),
  items: k.list(
    k.struct({
      alias: k.t(),
      label: k.nul(k.t()),
      receiveIdType: m.feishuReceiveIdTypeSchema,
      receiveIdPreview: k.t(),
    })
  ),
});
export const listFeishuTargetsDef = k.tool({
  name: "list_feishu_targets",
  description: "List configured Feishu target aliases that Buni can send messages to through the current Feishu integration.",
  inputSchema: listFeishuTargetsInputSchema,
  outputSchema: listFeishuTargetsOutputSchema,
});
export type ListFeishuTargetsOutput = k.Infer<typeof listFeishuTargetsOutputSchema>;
