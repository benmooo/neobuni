import * as k from "./schema-kit";
import * as m from "./send-qq-message";
export const listQqTargetsInputSchema = k.struct({});
export const listQqTargetsOutputSchema = k.struct({
  count: k.int(0),
  items: k.list(
    k.struct({
      alias: k.t(),
      label: k.nul(k.t()),
      targetType: m.qqTargetTypeSchema,
      targetIdPreview: k.t(),
    })
  ),
});
export const listQqTargetsDef = k.tool({
  name: "list_qq_targets",
  description: "List configured QQ target aliases that Buni can send messages to through the current QQ bot integration.",
  inputSchema: listQqTargetsInputSchema,
  outputSchema: listQqTargetsOutputSchema,
});
export type ListQqTargetsOutput = k.Infer<typeof listQqTargetsOutputSchema>;
