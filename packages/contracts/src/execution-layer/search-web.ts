import * as k from "./schema-kit";
import * as m from "./web-shared";
export const searchWebInputSchema = k.struct({
  query: k.t(300),
  domain: k.opt(k.t(200)),
  limit: k.dflt(k.int(1, 10), 5),
});
export const searchWebOutputSchema = k.struct({
  provider: m.webProviderSchema,
  query: k.t(),
  count: k.int(0),
  items: k.list(m.webSearchResultItemSchema),
});
export const searchWebDef = k.tool({
  name: "search_web",
  description:
    "Search the public web for candidate pages about a topic. Use this when the user wants sources or URLs to inspect next. It returns result candidates only, not full page content.",
  inputSchema: searchWebInputSchema,
  outputSchema: searchWebOutputSchema,
});
export type SearchWebInput = k.Infer<typeof searchWebInputSchema>;
export type SearchWebOutput = k.Infer<typeof searchWebOutputSchema>;
