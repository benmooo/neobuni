type Json = Record<string, unknown>;
type ContributionKind = "text" | "tool_activity";
type EndKind = "finish" | "abort" | "error";
type Outcome = "text" | "tool_only" | "empty" | "aborted" | "error";

interface Evidence {
  abortReason: string | null;
  contentLength: number;
  contributionKinds: ContributionKind[];
  durationMs: number | null;
  endedBy: EndKind | null;
  error: Json | null;
  finishReason: string | null;
  firstTokenAt: string | null;
  textCharCount: number;
  textPreview: string | null;
  textPreviewTruncated: boolean;
  toolCallCount: number;
  usage: Json | null;
}

const failureOutcomes = {
  aborted: {
    providerOutcome: "aborted",
    status: "aborted",
    errorCode: "aborted",
  },
  empty: {
    providerOutcome: "empty",
    status: "failed",
    errorCode: "empty_provider_response",
  },
  error: {
    providerOutcome: "error",
    status: "failed",
    errorCode: "provider_stream_failed",
  },
} as const;

type TurnResolution =
  | { providerOutcome: "text" | "tool_only"; status: "completed" }
  | ((typeof failureOutcomes)[keyof typeof failureOutcomes] & {
      error: Json;
    });

const PROVIDER_TEXT_PREVIEW_LIMIT = 1200;

const createProviderStreamEvidence = (): Evidence => ({
  abortReason: null,
  contentLength: 0,
  contributionKinds: [],
  durationMs: null,
  endedBy: null,
  error: null,
  finishReason: null,
  firstTokenAt: null,
  textCharCount: 0,
  textPreview: null,
  textPreviewTruncated: false,
  toolCallCount: 0,
  usage: null,
});

const patch = (e: Evidence, p: Partial<Evidence>): Evidence => ({ ...e, ...p });

const appendKind = (kinds: ContributionKind[], next: ContributionKind) => (kinds.includes(next) ? kinds : [...kinds, next]);

const normalizeAbortReason = (reason: unknown): string => {
  if (typeof reason === "string" && reason.trim().length > 0) {
    return reason;
  }
  if (reason instanceof Error) {
    return reason.message.trim().length > 0 ? `${reason.name}: ${reason.message}` : reason.name;
  }
  if (reason && typeof reason === "object" && "message" in reason) {
    const message = (reason as { message?: unknown }).message;
    if (typeof message === "string" && message.trim().length > 0) {
      return message;
    }
  }
  return "aborted";
};

const recordProviderTextContribution = (e: Evidence, input: { delta: string; timestampIso: string }): Evidence => {
  const existing = e.textPreview ?? "";
  const atLimit = existing.length >= PROVIDER_TEXT_PREVIEW_LIMIT;
  const textPreview = atLimit ? existing : existing + input.delta.slice(0, PROVIDER_TEXT_PREVIEW_LIMIT - existing.length);
  return patch(e, {
    contributionKinds: appendKind(e.contributionKinds, "text"),
    textCharCount: e.textCharCount + input.delta.length,
    textPreview,
    textPreviewTruncated: e.textPreviewTruncated || atLimit || textPreview.length < existing.length + input.delta.length,
    firstTokenAt: e.firstTokenAt ?? input.timestampIso,
  });
};

const recordProviderToolActivity = (e: Evidence): Evidence =>
  patch(e, {
    contributionKinds: appendKind(e.contributionKinds, "tool_activity"),
    toolCallCount: e.toolCallCount + 1,
  });

const finishProviderStream = (
  e: Evidence,
  input: {
    finishReason: string | null;
    durationMs: number;
    contentLength: number;
    contentPreview?: string | null;
    contentPreviewTruncated?: boolean;
    usage: Json | null;
  }
): Evidence =>
  patch(e, {
    endedBy: "finish",
    finishReason: input.finishReason,
    durationMs: input.durationMs,
    contentLength: input.contentLength,
    textPreview: input.contentPreview ?? e.textPreview,
    textPreviewTruncated: input.contentPreviewTruncated ?? e.textPreviewTruncated,
    usage: input.usage,
  });

const abortProviderStream = (e: Evidence, input: { durationMs: number; reason: unknown }): Evidence =>
  patch(e, {
    endedBy: "abort",
    durationMs: input.durationMs,
    abortReason: normalizeAbortReason(input.reason),
  });

const errorProviderStream = (e: Evidence, input: { durationMs: number; error: Json }): Evidence =>
  patch(e, {
    endedBy: "error",
    durationMs: input.durationMs,
    error: input.error,
  });

const classifyProviderStreamOutcome = (e: Evidence): Outcome => {
  if (e.endedBy === "error") {
    return "error";
  }
  if (e.endedBy === "abort") {
    return "aborted";
  }
  if (e.textCharCount > 0) {
    return "text";
  }
  return e.toolCallCount > 0 ? "tool_only" : "empty";
};

const getProviderSpanStatus = (outcome: Outcome) => (outcome === "error" ? "failed" : "completed");

const toProviderStreamOutput = (e: Evidence, outcome: Outcome) => {
  const { abortReason, endedBy: _endedBy, error: _error, ...rest } = e;
  return {
    ...rest,
    providerOutcome: outcome,
    ...(outcome === "aborted" ? { abortReason } : {}),
  };
};

const resolveTurnFromProviderOutcome = (input: { evidence: Evidence; providerKey: string; modelKey: string }): TurnResolution => {
  const providerOutcome = classifyProviderStreamOutcome(input.evidence);
  if (providerOutcome === "text" || providerOutcome === "tool_only") {
    return { providerOutcome, status: "completed" };
  }
  return {
    ...failureOutcomes[providerOutcome],
    error: {
      providerOutcome,
      providerKey: input.providerKey,
      modelKey: input.modelKey,
      providerStream: toProviderStreamOutput(input.evidence, providerOutcome),
      ...(providerOutcome === "error" && input.evidence.error ? { providerError: input.evidence.error } : {}),
    },
  };
};

export type {
  ContributionKind as ProviderContributionKind,
  EndKind as ProviderStreamEndKind,
  Evidence as ProviderStreamEvidence,
  Outcome as ProviderStreamOutcome,
  TurnResolution as ProviderTurnResolution,
};
export {
  abortProviderStream,
  classifyProviderStreamOutcome,
  createProviderStreamEvidence,
  errorProviderStream,
  finishProviderStream,
  getProviderSpanStatus,
  recordProviderTextContribution,
  recordProviderToolActivity,
  resolveTurnFromProviderOutcome,
  toProviderStreamOutput,
};
