import type { FeishuReceiveIdType, ListFeishuDeliveryLogsInput, ListFeishuDeliveryLogsOutput, ListFeishuTargetsOutput } from "@neobuni/contracts";
import { Database, listEvents } from "@neobuni/db";
import { Context, Effect, Layer, Option, Schema } from "effect";

import { FeishuService, previewReceiveId } from "./feishu";
import { type ConfigError, decodeWith, provideDatabase, type ServiceError, unknownToTrimmedStringOrNull } from "./internal";

interface FeishuToolSuiteServiceShape {
  listDeliveryLogsFromRequest: (input: {
    profileId: string;
    request: ListFeishuDeliveryLogsInput;
  }) => Effect.Effect<ListFeishuDeliveryLogsOutput, ServiceError>;
  listTargetsFromRequest: (input: { profileId: string }) => Effect.Effect<ListFeishuTargetsOutput, ConfigError>;
}

const payloadSchema = Schema.Struct({
  conversationId: unknownToTrimmedStringOrNull,
  messageId: unknownToTrimmedStringOrNull,
  preview: unknownToTrimmedStringOrNull,
  receiveId: unknownToTrimmedStringOrNull,
  receiveIdType: unknownToTrimmedStringOrNull,
  targetAlias: unknownToTrimmedStringOrNull,
  turnId: unknownToTrimmedStringOrNull,
});
const receiveIdTypeSchema = Schema.Literals(["chat_id", "open_id", "user_id", "union_id", "email"]);

export class FeishuToolSuiteService extends Context.Service<FeishuToolSuiteService, FeishuToolSuiteServiceShape>()(
  "@neobuni/server/integrations/FeishuToolSuiteService"
) {
  static readonly layer = Layer.effect(
    FeishuToolSuiteService,
    Effect.gen(function* () {
      const database = yield* Database;
      const feishu = yield* FeishuService;
      const runDb = provideDatabase(database);

      const listDeliveryLogsFromRequest = Effect.fnUntraced(function* (input: { profileId: string; request: ListFeishuDeliveryLogsInput }) {
        const rows = yield* runDb(listEvents(input.profileId));
        const items = rows
          .filter((event) => event.type === "tool.send_feishu_message")
          .filter((event) => input.request.targetAlias === undefined || event.payload.targetAlias === input.request.targetAlias)
          .slice(0, input.request.limit ?? 20)
          .map((event) => {
            const payload = Option.getOrElse(decodeWith(payloadSchema, event.payload), () => null);
            const receiveIdType: FeishuReceiveIdType =
              payload && payload.receiveIdType !== null
                ? Option.getOrElse(decodeWith(receiveIdTypeSchema, payload.receiveIdType), () => "chat_id" as const)
                : "chat_id";
            return {
              sentAt: event.createdAt,
              eventType: event.type,
              targetAlias: payload?.targetAlias ?? null,
              receiveIdType,
              receiveIdPreview: previewReceiveId(payload?.receiveId ?? "unknown"),
              messageId: payload?.messageId ?? null,
              preview: payload?.preview ?? "No preview available.",
              conversationId: payload?.conversationId ?? null,
              turnId: payload?.turnId ?? null,
            };
          });
        return { count: items.length, items };
      });

      const listTargetsFromRequest = Effect.fnUntraced(function* (input: { profileId: string }) {
        const items = yield* feishu.listTargets(input.profileId);
        return { count: items.length, items };
      });

      return FeishuToolSuiteService.of({ listDeliveryLogsFromRequest, listTargetsFromRequest });
    })
  );
}

export type { FeishuToolSuiteServiceShape };
