import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";

import * as m from "./send-qq-message";
export const listQqTargetsInputSchema = Schema.Struct({});
export const listQqTargetsOutputSchema = Schema.Struct({
  count: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  items: Schema.Array(
    Schema.Struct({
      alias: Schema.Trim.check(Schema.isMinLength(1)),
      label: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
      targetType: m.qqTargetTypeSchema,
      targetIdPreview: Schema.Trim.check(Schema.isMinLength(1)),
    })
  ),
});
export const listQqTargetsDef = toolDefinition({
  name: "list_qq_targets",
  description: "List configured QQ target aliases that Buni can send messages to through the current QQ bot integration.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(listQqTargetsInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(listQqTargetsOutputSchema)),
});
export type ListQqTargetsOutput = typeof listQqTargetsOutputSchema.Type;
