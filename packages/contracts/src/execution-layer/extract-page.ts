import * as k from "./schema-kit";
import * as m from "./web-shared";
export const extractPageInputSchema = k.struct({
  url: k.url,
  instruction: k.t(2000),
  schema: k.opt(k.dict),
});
export const extractPageOutputSchema = k.struct({
  provider: m.webProviderSchema,
  document: m.webPageDocumentSchema,
  data: k.unk,
  generatedSchema: k.nul(k.dict),
});
export const extractPageDef = k.tool({
  name: "extract_page",
  description:
    "Extract structured JSON from a single web page. Use this when the user wants fields, entities, pricing tables, timelines, or other structured information from a URL.",
  inputSchema: extractPageInputSchema,
  outputSchema: extractPageOutputSchema,
});
export type ExtractPageInput = k.Infer<typeof extractPageInputSchema>;
export type ExtractPageOutput = k.Infer<typeof extractPageOutputSchema>;
