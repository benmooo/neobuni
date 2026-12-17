import * as k from "./schema-kit";
export const savePageToKnowledgeInputSchema = k.struct({
  url: k.url,
  title: k.opt(k.t(200)),
  trustLevel: k.dflt(k.csv("imported,curated"), "imported"),
});
export const savePageToKnowledgeOutputSchema = k.struct({
  saved: k.bool,
  documentId: k.t(),
  created: k.bool,
  chunkCount: k.int(0),
  factCount: k.int(0),
  sourceUri: k.url,
  note: k.opt(k.t()),
});
export const savePageToKnowledgeDef = k.tool({
  name: "save_page_to_knowledge",
  description:
    "Fetch a web page, normalize it, and ingest it into Buni knowledge. Use this when the user explicitly wants to keep a page as reusable world knowledge.",
  inputSchema: savePageToKnowledgeInputSchema,
  outputSchema: savePageToKnowledgeOutputSchema,
});
export type SavePageToKnowledgeInput = k.Infer<typeof savePageToKnowledgeInputSchema>;
export type SavePageToKnowledgeOutput = k.Infer<typeof savePageToKnowledgeOutputSchema>;
