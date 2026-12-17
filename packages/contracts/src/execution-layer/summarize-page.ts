import * as k from "./schema-kit";
import * as m from "./web-shared";
export const summarizePageInputSchema = k.struct({
  url: k.url,
  goal: k.opt(k.t(1000)),
  length: k.dflt(m.webSummaryLengthSchema, "medium"),
});
const { url, finalUrl, title, siteName, publishedAt } = m.webPageDocumentSchema.fields;
export const summarizePageOutputSchema = k.struct({
  document: k.struct({ url, finalUrl, title, siteName, publishedAt }),
  summary: k.t(),
  notes: k.list(k.t()),
});
export const summarizePageDef = k.tool({
  name: "summarize_page",
  description:
    "Open one page and return a concise grounded summary. Use this when the user wants the key points of a URL before deciding whether to inspect or save it.",
  inputSchema: summarizePageInputSchema,
  outputSchema: summarizePageOutputSchema,
});
export type SummarizePageInput = k.Infer<typeof summarizePageInputSchema>;
export type SummarizePageOutput = k.Infer<typeof summarizePageOutputSchema>;
