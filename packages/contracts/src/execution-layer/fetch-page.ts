import * as k from "./schema-kit";
import * as m from "./web-shared";
export const fetchPageInputSchema = k.struct({ url: k.url });
export const fetchPageOutputSchema = k.struct({
  provider: m.webProviderSchema,
  document: m.webPageDocumentSchema,
});
export const fetchPageDef = k.tool({
  name: "fetch_page",
  description:
    "Fetch and normalize one web page into clean content plus metadata. Use this before saving a page to knowledge or before asking for detailed content analysis.",
  inputSchema: fetchPageInputSchema,
  outputSchema: fetchPageOutputSchema,
});
export type FetchPageInput = k.Infer<typeof fetchPageInputSchema>;
export type FetchPageOutput = k.Infer<typeof fetchPageOutputSchema>;
