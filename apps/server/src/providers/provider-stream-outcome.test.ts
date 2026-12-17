import { describe, expect, it } from "@effect/vitest";

import {
  abortProviderStream,
  createProviderStreamEvidence,
  errorProviderStream,
  finishProviderStream,
  recordProviderTextContribution,
  recordProviderToolActivity,
  resolveTurnFromProviderOutcome,
} from "./provider-stream-outcome";

const providerKey = "openai";
const modelKey = "gpt-4.1";
const resolve = (evidence: ReturnType<typeof createProviderStreamEvidence>) => resolveTurnFromProviderOutcome({ evidence, providerKey, modelKey });
const emptyOutput = {
  contributionKinds: [],
  firstTokenAt: null,
  finishReason: null,
  durationMs: 120,
  contentLength: 0,
  textCharCount: 0,
  textPreview: null,
  textPreviewTruncated: false,
  toolCallCount: 0,
  usage: null,
};
const finishInput = {
  finishReason: "stop",
  durationMs: 120,
  contentLength: 0,
  usage: null,
};

describe("resolveTurnFromProviderOutcome", () => {
  it("maps text evidence to completed", () => {
    const evidence = finishProviderStream(
      recordProviderTextContribution(createProviderStreamEvidence(), {
        delta: "hello",
        timestampIso: "2026-04-30T00:00:00.000Z",
      }),
      { ...finishInput, contentLength: 5 }
    );
    expect(resolve(evidence)).toEqual({
      providerOutcome: "text",
      status: "completed",
    });
  });

  it("maps tool-only evidence to completed", () => {
    const evidence = finishProviderStream(recordProviderToolActivity(createProviderStreamEvidence()), { ...finishInput, finishReason: "tool_calls" });
    expect(resolve(evidence)).toEqual({
      providerOutcome: "tool_only",
      status: "completed",
    });
  });

  it("maps empty evidence to empty_provider_response", () => {
    const evidence = finishProviderStream(createProviderStreamEvidence(), {
      ...finishInput,
      finishReason: null,
    });
    expect(resolve(evidence)).toEqual({
      providerOutcome: "empty",
      status: "failed",
      errorCode: "empty_provider_response",
      error: {
        providerOutcome: "empty",
        providerKey,
        modelKey,
        providerStream: { ...emptyOutput, providerOutcome: "empty" },
      },
    });
  });

  it("maps aborted evidence to aborted", () => {
    const evidence = abortProviderStream(createProviderStreamEvidence(), {
      durationMs: 120,
      reason: "aborted",
    });
    expect(resolve(evidence)).toEqual({
      providerOutcome: "aborted",
      status: "aborted",
      errorCode: "aborted",
      error: {
        providerOutcome: "aborted",
        providerKey,
        modelKey,
        providerStream: {
          ...emptyOutput,
          providerOutcome: "aborted",
          abortReason: "aborted",
        },
      },
    });
  });

  it("maps provider errors to provider_stream_failed", () => {
    const evidence = errorProviderStream(createProviderStreamEvidence(), {
      durationMs: 120,
      error: { name: "ProviderError", message: "boom" },
    });
    expect(resolve(evidence)).toEqual({
      providerOutcome: "error",
      status: "failed",
      errorCode: "provider_stream_failed",
      error: {
        providerOutcome: "error",
        providerKey,
        modelKey,
        providerStream: { ...emptyOutput, providerOutcome: "error" },
        providerError: { name: "ProviderError", message: "boom" },
      },
    });
  });
});
