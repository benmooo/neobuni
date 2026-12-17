import * as k from "./schema-kit";

const citationFields = {
  chapter: k.nul(k.t(200)),
  locator: k.nul(k.t(300)),
  page: k.nul(k.int(1)),
  pageEnd: k.nul(k.int(1)),
};
export const knowledgeCitationSchema = k.struct(citationFields);
export const searchKnowledgeInputSchema = k.struct({
  query: k.t(300),
  limit: k.dflt(k.int(1, 10), 5),
  documentTitle: k.opt(k.t(200)),
});
export const searchKnowledgeOutputSchema = k.struct({
  query: k.t(),
  count: k.int(0),
  items: k.list(
    k.struct({
      ...citationFields,
      chunkId: k.t(),
      chunkIndex: k.int(0),
      documentId: k.t(),
      documentTitle: k.t(),
      score: k.number,
      text: k.t(4000),
    })
  ),
});
export const searchKnowledgeDef = k.tool({
  name: "search_knowledge",
  description:
    "Search the user's ingested textbooks, notes and saved pages. Use this before saying you cannot access files, and before guessing a chapter or page number. Cite results with the returned locator (for example 第2章 p.34-35).",
  inputSchema: searchKnowledgeInputSchema,
  outputSchema: searchKnowledgeOutputSchema,
});
export const listKnowledgeInputSchema = k.struct({
  limit: k.dflt(k.int(1, 50), 20),
});
export const listKnowledgeOutputSchema = k.struct({
  count: k.int(0),
  documents: k.list(
    k.struct({
      id: k.t(),
      title: k.t(),
      sourceType: k.t(),
      trustLevel: k.t(),
      chunkCount: k.int(0),
      updatedAt: k.t(),
    })
  ),
});
export const listKnowledgeDef = k.tool({
  name: "list_knowledge",
  description:
    "List the documents in the user's knowledge base (textbooks, notes, saved pages) with their chunk counts. Use this when the user asks what material you can read.",
  inputSchema: listKnowledgeInputSchema,
  outputSchema: listKnowledgeOutputSchema,
});
export type ListKnowledgeInput = k.Infer<typeof listKnowledgeInputSchema>;
export type ListKnowledgeOutput = k.Infer<typeof listKnowledgeOutputSchema>;
export type SearchKnowledgeInput = k.Infer<typeof searchKnowledgeInputSchema>;
export type SearchKnowledgeOutput = k.Infer<typeof searchKnowledgeOutputSchema>;
