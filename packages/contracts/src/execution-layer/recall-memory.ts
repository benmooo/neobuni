import * as k from "./schema-kit";
export const recallMemoryInputSchema = k.struct({
  query: k.t(),
  keywords: k.opt(k.list(k.t(), { max: 8 })),
  limit: k.opt(k.int(1, 8)),
});
export const recallMemoryDef = k.tool({
  name: "recall_memory",
  description: "Search the user's long-term memory for relevant personal context when needed.",
  inputSchema: recallMemoryInputSchema,
  outputSchema: k.struct({
    recalled: k.bool,
    query: k.str,
    keywords: k.list(k.str),
    memories: k.list(
      k.struct({
        id: k.str,
        content: k.str,
        type: k.str,
        keywords: k.list(k.str),
        importance: k.number,
        similarity: k.number,
      })
    ),
    error: k.opt(k.str),
  }),
});
