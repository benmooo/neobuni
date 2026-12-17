import * as news from "./news-shared";
import * as k from "./schema-kit";
export const listNewsBriefsInputSchema = k.struct({});
export const listNewsBriefsOutputSchema = k.struct({
  count: k.int(0),
  items: k.list(news.newsBriefSchema),
});
export const listNewsBriefsDef = k.tool({
  name: "list_news_briefs",
  description:
    "List Buni's curated multi-source news briefs. Use this when the user asks for a default AI, tech, or China brief instead of naming a single source.",
  inputSchema: listNewsBriefsInputSchema,
  outputSchema: listNewsBriefsOutputSchema,
});
export type ListNewsBriefsInput = k.Infer<typeof listNewsBriefsInputSchema>;
export type ListNewsBriefsOutput = k.Infer<typeof listNewsBriefsOutputSchema>;
