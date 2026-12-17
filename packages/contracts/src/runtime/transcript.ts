import { type ModelMessage, modelMessagesToUIMessages } from "@tanstack/ai";

import { array, type Infer, literal, literals, optional, passthrough, record, Schema, standardSchema, trimmedString, union } from "../schema";

const transcriptVersionSchema = literal(1);

const persistedMessageRoleSchema = literals(["system", "user", "assistant", "tool"]);

const uiTranscriptRoleSchema = literals(["system", "user", "assistant", "tool", "reasoning"]);

const uiTranscriptPartSchema = passthrough({
  type: trimmedString({ min: 1 }),
});

const uiTranscriptMessageSchema = standardSchema(
  Schema.Struct({
    role: uiTranscriptRoleSchema,
    parts: array(uiTranscriptPartSchema, { min: 1 }),
  })
);

const uiTranscriptSchema = standardSchema(
  Schema.Struct({
    version: transcriptVersionSchema,
    messages: array(uiTranscriptMessageSchema, { min: 1 }),
  })
);

const transcriptEnvelopeSchema = standardSchema(
  Schema.Struct({
    ui: uiTranscriptSchema,
  })
);

const hydratedUiMessageSchema = standardSchema(
  passthrough({
    id: trimmedString({ min: 1 }),
    role: uiTranscriptRoleSchema,
    parts: array(uiTranscriptPartSchema),
    metadata: optional(record(Schema.Unknown)),
    createdAt: optional(Schema.Date),
  })
);

const persistedMessageSchema = standardSchema(
  Schema.Struct({
    id: trimmedString({ min: 1 }),
    role: persistedMessageRoleSchema,
    content: Schema.String,
    metadata: optional(record(Schema.Unknown)),
    createdAt: optional(union([Schema.String, Schema.Date])),
  })
);

type TranscriptEnvelope = Infer<typeof transcriptEnvelopeSchema>;
type UiTranscript = Infer<typeof uiTranscriptSchema>;
type UiTranscriptMessage = Infer<typeof uiTranscriptMessageSchema>;
type HydratedUiMessage = Infer<typeof hydratedUiMessageSchema>;
type PersistedMessage = Infer<typeof persistedMessageSchema>;

const TRANSCRIPT_VERSION = 1 as const;

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

const parseWithSchema = <S extends Schema.Top>(schema: S, value: unknown): Infer<S> | null => {
  const result = Schema.decodeUnknownResult(schema as unknown as Schema.ConstraintDecoder<unknown>)(value);
  return result._tag === "Success" ? (result.success as Infer<S>) : null;
};

const serializeUiTranscript = (messages: readonly ModelMessage[]): UiTranscript | null => {
  const storedMessages = modelMessagesToUIMessages([...messages]).flatMap((message) => {
    const parsed = parseWithSchema(uiTranscriptMessageSchema, {
      role: message.role,
      parts: message.parts.map((part) => ({ ...part })),
    });

    return parsed ? [parsed] : [];
  });

  if (storedMessages.length === 0) {
    return null;
  }

  return {
    version: TRANSCRIPT_VERSION,
    messages: storedMessages,
  };
};

const serializeTranscriptEnvelope = (messages: readonly ModelMessage[]): TranscriptEnvelope | null => {
  const ui = serializeUiTranscript(messages);

  return ui
    ? {
        ui,
      }
    : null;
};

const readUiTranscript = (persistedMessage: PersistedMessage): UiTranscript | null =>
  parseWithSchema(
    uiTranscriptSchema,
    isRecord(persistedMessage.metadata?.transcript) && isRecord(persistedMessage.metadata.transcript.ui) ? persistedMessage.metadata.transcript.ui : null
  );

const normalizePersistedMessages = (messages: PersistedMessage[]): ModelMessage[] =>
  messages.flatMap((message) =>
    message.role === "system"
      ? []
      : [
          {
            role: message.role,
            content: message.content,
          } satisfies ModelMessage,
        ]
  );

const toCreatedAtDate = (createdAt: PersistedMessage["createdAt"]): Date | undefined => {
  if (createdAt instanceof Date) {
    return createdAt;
  }

  return typeof createdAt === "string" ? new Date(createdAt) : undefined;
};

const omitRenderMetadata = (metadata: Record<string, unknown>) => {
  if (!("render" in metadata)) {
    return metadata;
  }

  const { render: _render, ...rest } = metadata;
  return rest;
};

const toHydratedUiMessageId = (message: PersistedMessage, index: number, total: number) =>
  index === total - 1 ? message.id : `${message.id}:transcript:${index}`;

const toFallbackUiTranscriptMessage = (message: PersistedMessage): UiTranscriptMessage => ({
  role: message.role,
  parts: [
    {
      type: "text",
      content: message.content,
    },
  ],
});

const expandPersistedMessagesToHydratedUiMessages = (messages: PersistedMessage[]): HydratedUiMessage[] =>
  messages.flatMap((message) => {
    const transcriptMessages = readUiTranscript(message)?.messages ?? [toFallbackUiTranscriptMessage(message)];
    const createdAt = toCreatedAtDate(message.createdAt);

    return transcriptMessages.map((transcriptMessage, index) => {
      const isFinalTranscriptMessage = index === transcriptMessages.length - 1;
      const metadata = message.metadata ?? {};
      const hydratedMetadata = isFinalTranscriptMessage ? metadata : omitRenderMetadata(metadata);

      return {
        id: toHydratedUiMessageId(message, index, transcriptMessages.length),
        role: transcriptMessage.role,
        parts: transcriptMessage.parts,
        ...(Object.keys(hydratedMetadata).length > 0 ? { metadata: hydratedMetadata } : {}),
        ...(createdAt ? { createdAt } : {}),
      };
    });
  });

export type { HydratedUiMessage, PersistedMessage, TranscriptEnvelope, UiTranscript, UiTranscriptMessage };
export {
  expandPersistedMessagesToHydratedUiMessages,
  hydratedUiMessageSchema,
  normalizePersistedMessages,
  persistedMessageSchema,
  readUiTranscript,
  serializeTranscriptEnvelope,
  serializeUiTranscript,
  transcriptEnvelopeSchema,
  uiTranscriptMessageSchema,
  uiTranscriptSchema,
};
