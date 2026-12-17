import { Effect, Option, Schema } from "effect";

import { type OpenAICompatibleConfig, ProviderService } from "../providers/ProviderService";
import { decodeModelJson } from "./llm-json";

interface ExtractedMemory {
  content: string;
  importance: number;
  keywords: string[];
  type: "event" | "thought" | "preference" | "fact" | "task";
  unresolved: boolean;
}

interface InstantDigestResult {
  keywords: string[];
  shouldRecall: boolean;
}

const defaulted = <S extends Schema.Top>(schema: S, value: S["Type"]) => schema.pipe(Schema.withDecodingDefault(Effect.succeed(value)));

const extractedMemorySchema = Schema.Struct({
  content: Schema.String,
  importance: defaulted(Schema.Finite, 0.5),
  keywords: defaulted(Schema.Array(Schema.String), []),
  type: Schema.Literals(["event", "thought", "preference", "fact", "task"]),
  unresolved: defaulted(Schema.Boolean, false),
});

const extractedMemoriesSchema = Schema.Array(extractedMemorySchema);

const instantDigestSchema = Schema.Struct({ keywords: defaulted(Schema.Array(Schema.String), []), shouldRecall: defaulted(Schema.Boolean, false) });

const EXTRACT_PROMPT = `You are a memory extraction assistant. Analyze the conversation below and extract important memories.

For each memory, provide:
- content: A concise summary (1-2 sentences)
- type: One of "event", "thought", "preference", "fact", "task"
- keywords: Up to 5 relevant keywords
- importance: A score from 0 to 1 (0.7+ for significant events/preferences, 0.3-0.6 for casual mentions)
- unresolved: true if this is a pending plan/question/task that needs follow-up

Return a JSON array of memories. If no significant memories found, return an empty array.
Only extract genuinely important information worth remembering long-term.
Return valid JSON only, with no markdown fences or extra prose.`;

const INSTANT_DIGEST_PROMPT = `You are a memory router. Given a user message, decide if we should search the user's long-term memory for relevant context.

Return JSON: { "shouldRecall": boolean, "keywords": string[] }

Say shouldRecall=true when the user:
- References past events ("remember when...", "last time...", "之前", "上次")
- Asks about their own preferences, plans, or history
- Mentions topics that likely have prior context

Say shouldRecall=false for:
- Casual greetings or small talk
- Questions about general knowledge (not personal)
- Commands or requests with no personal context needed

Return valid JSON only, with no markdown fences or extra prose.`;

const extractMemories = Effect.fn("memoryReasoning.extractMemories")(function* (config: OpenAICompatibleConfig, messagesText: string) {
  const provider = yield* ProviderService;
  const text = yield* provider.createChatCompletion(config, [
    { role: "system", content: EXTRACT_PROMPT },
    { role: "user", content: messagesText },
  ]);
  return Option.getOrElse(decodeModelJson(extractedMemoriesSchema, text), () => [] as ExtractedMemory[]).map((memory) => ({
    ...memory,
    keywords: [...memory.keywords],
  }));
});

const runInstantDigestLLM = Effect.fn("memoryReasoning.runInstantDigestLLM")(function* (config: OpenAICompatibleConfig, userMessage: string) {
  const provider = yield* ProviderService;
  const text = yield* provider.createChatCompletion(config, [
    { role: "system", content: INSTANT_DIGEST_PROMPT },
    { role: "user", content: userMessage },
  ]);
  const parsed = Option.getOrElse(decodeModelJson(instantDigestSchema, text), (): InstantDigestResult => ({ shouldRecall: false, keywords: [] }));
  return { shouldRecall: parsed.shouldRecall, keywords: [...parsed.keywords] };
});

export type { ExtractedMemory, InstantDigestResult, OpenAICompatibleConfig };
export { extractMemories, runInstantDigestLLM };
