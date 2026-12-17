import * as k from "./schema-kit";
export const nowInputSchema = k.struct({});
export const nowOutputSchema = k.struct({
  referenceNow: k.iso,
  timezone: k.t(80),
  localDisplay: k.t(),
});
export const nowDef = k.tool({
  name: "now",
  description:
    "Return the server-side current time for this turn plus the effective timezone. Use this before reasoning about relative dates or times yourself.",
  inputSchema: nowInputSchema,
  outputSchema: nowOutputSchema,
});
export type NowOutput = k.Infer<typeof nowOutputSchema>;
