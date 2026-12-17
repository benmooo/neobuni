import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";
import { isoDateTimeSchema } from "../platform/common/base";

export const nowInputSchema = Schema.Struct({});
export const nowOutputSchema = Schema.Struct({
  referenceNow: isoDateTimeSchema,
  timezone: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
  localDisplay: Schema.Trim.check(Schema.isMinLength(1)),
});
export const nowDef = toolDefinition({
  name: "now",
  description:
    "Return the server-side current time for this turn plus the effective timezone. Use this before reasoning about relative dates or times yourself.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(nowInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(nowOutputSchema)),
});
export type NowOutput = typeof nowOutputSchema.Type;
