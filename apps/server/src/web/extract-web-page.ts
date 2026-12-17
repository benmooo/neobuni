import type { ExtractPageInput } from "@neobuni/contracts";
import { ProviderError } from "@neobuni/contracts";
import { Effect } from "effect";

import { parseJsonValue } from "../digest/llm-json";
import type { WebPageDocument } from "../integrations/web/types";
import { ProviderService } from "../providers/ProviderService";
import { loadWebReasoningConfig } from "./reasoning-config";

interface ExtractWebPageResult {
  data: unknown;
  generatedSchema: Record<string, unknown> | null;
  notes: string[];
}

const EXTRACT_SOURCE_CHAR_LIMIT = 12_000;

const chooseExtractSource = (document: WebPageDocument) => (document.markdown.trim().length > 0 ? document.markdown : document.plainText);

const truncateContent = (content: string) =>
  content.length <= EXTRACT_SOURCE_CHAR_LIMIT ? { content, truncated: false } : { content: content.slice(0, EXTRACT_SOURCE_CHAR_LIMIT), truncated: true };

const parseJson = (text: string): unknown => parseJsonValue(text);

const buildExtractMessages = (input: { content: string; document: WebPageDocument; instruction: string; schema?: Record<string, unknown> }) => [
  {
    role: "system" as const,
    content:
      "You extract structured JSON from one web page. Use only facts present in the supplied page content. Do not invent values. Return JSON only, with no markdown fences or prose.",
  },
  {
    role: "user" as const,
    content: [
      `Instruction: ${input.instruction}`,
      input.schema ? `Target JSON shape:\n${JSON.stringify(input.schema)}` : "Target JSON shape: choose fields that fit the instruction.",
      ["Page metadata:", `- Title: ${input.document.title ?? "unknown"}`, `- URL: ${input.document.finalUrl}`].join("\n"),
      `Page content:\n${input.content}`,
    ].join("\n\n"),
  },
];

const extractWebPage = Effect.fn("web.extractWebPage")(function* (input: {
  profileId: string;
  document: WebPageDocument;
  instruction: string;
  schema?: ExtractPageInput["schema"];
  signal?: AbortSignal;
}) {
  const reasoningConfig = yield* loadWebReasoningConfig(input.profileId);
  if (reasoningConfig === null) {
    return yield* new ProviderError({
      provider: "reasoning",
      operation: "extract_page",
      message: "No reasoning provider is configured for extract_page.",
      retryable: false,
    });
  }
  const provider = yield* ProviderService;
  const prepared = truncateContent(chooseExtractSource(input.document).trim());
  const text = yield* provider.createChatCompletion(
    reasoningConfig,
    buildExtractMessages({ content: prepared.content, document: input.document, instruction: input.instruction, schema: input.schema }),
    {
      maxTokens: 2000,
      signal: input.signal,
      temperature: 0,
    }
  );
  const data = parseJson(text);
  if (data === null) {
    return yield* new ProviderError({
      provider: "reasoning",
      operation: "extract_page",
      message: "Extract provider returned non-JSON output.",
      retryable: false,
    });
  }
  return { data, generatedSchema: null, notes: prepared.truncated ? ["content_truncated"] : [] } satisfies ExtractWebPageResult;
});

export type { ExtractWebPageResult };
export { buildExtractMessages, extractWebPage, parseJson };
