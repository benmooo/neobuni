import type { SummarizePageInput } from "@neobuni/contracts";
import { ProviderError } from "@neobuni/contracts";
import { Effect } from "effect";

import type { WebPageDocument } from "../integrations/web/types";
import { ProviderService } from "../providers/ProviderService";
import { loadWebReasoningConfig } from "./reasoning-config";

type SummaryLength = SummarizePageInput["length"];
interface SummarizeWebPageResult {
  notes: string[];
  summary: string;
}

const SUMMARY_SOURCE_CHAR_LIMIT = 12_000;

const chooseSummarySource = (document: WebPageDocument) => (document.markdown.trim().length > 0 ? document.markdown : document.plainText);

const truncateContent = (content: string) =>
  content.length <= SUMMARY_SOURCE_CHAR_LIMIT ? { content, truncated: false } : { content: content.slice(0, SUMMARY_SOURCE_CHAR_LIMIT), truncated: true };

const lengthInstruction = (length: SummaryLength) =>
  length === "short" ? "Write 2-3 sentences." : length === "long" ? "Write 2 short paragraphs that stay concise and factual." : "Write 4-6 sentences.";

const maxTokensForLength = (length: SummaryLength) => (length === "short" ? 220 : length === "long" ? 720 : 420);

const buildSummaryMessages = (input: { document: WebPageDocument; content: string; goal?: string; length: SummaryLength }) => [
  {
    role: "system" as const,
    content: "You summarize one web page for an AI agent. Keep the summary grounded in the supplied page content. Do not invent facts. Return plain text only.",
  },
  {
    role: "user" as const,
    content: [
      input.goal ? `User goal: ${input.goal}` : null,
      `Length requirement: ${lengthInstruction(input.length)}`,
      [
        "Page metadata:",
        `- Title: ${input.document.title ?? "unknown"}`,
        `- Site: ${input.document.siteName ?? "unknown"}`,
        `- URL: ${input.document.finalUrl}`,
        `- Published at: ${input.document.publishedAt ?? "unknown"}`,
      ].join("\n"),
      `Page content:\n${input.content}`,
      "Return only the summary text.",
    ]
      .filter((value): value is string => value !== null)
      .join("\n\n"),
  },
];

const summarizeWebPage = Effect.fn("web.summarizeWebPage")(function* (input: {
  profileId: string;
  document: WebPageDocument;
  goal?: string;
  length: SummaryLength;
  signal?: AbortSignal;
}) {
  const reasoningConfig = yield* loadWebReasoningConfig(input.profileId);
  if (reasoningConfig === null) {
    return yield* new ProviderError({
      provider: "reasoning",
      operation: "summarize_page",
      message: "No reasoning provider is configured for summarize_page.",
      retryable: false,
    });
  }
  const provider = yield* ProviderService;
  const prepared = truncateContent(chooseSummarySource(input.document).trim());
  const summary = (yield* provider.createChatCompletion(
    reasoningConfig,
    buildSummaryMessages({ document: input.document, content: prepared.content, goal: input.goal, length: input.length }),
    {
      temperature: 0.2,
      maxTokens: maxTokensForLength(input.length),
      signal: input.signal,
    }
  )).trim();
  if (summary.length === 0) {
    return yield* new ProviderError({
      provider: "reasoning",
      operation: "summarize_page",
      message: "Summarize provider returned an empty summary.",
      retryable: false,
    });
  }
  return { summary, notes: [...(input.goal ? ["goal_applied"] : []), ...(prepared.truncated ? ["content_truncated"] : [])] } satisfies SummarizeWebPageResult;
});

export type { SummarizeWebPageResult };
export { chooseSummarySource, summarizeWebPage };
