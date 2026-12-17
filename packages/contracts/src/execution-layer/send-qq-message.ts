import { toolDefinition } from "@tanstack/ai";
import { Schema } from "effect";

export const qqTargetTypeSchema = Schema.Literals(["group_openid", "user_openid"]);
export const qqMessagePayloadSchema = Schema.Struct({
  type: Schema.Literal("text"),
  text: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(20_000)),
});
export const sendQqMessageInputSchema = Schema.Struct({
  targetAlias: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(120))),
  targetType: Schema.optional(qqTargetTypeSchema),
  targetId: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(300))),
  message: qqMessagePayloadSchema,
  eventId: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(300))),
  msgId: Schema.optional(Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(300))),
  msgSeq: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(1), Schema.isLessThanOrEqualTo(10_000))),
}).check(
  Schema.makeFilter((value) => {
    const problems: { path: PropertyKey[]; issue: string }[] = [];
    if (value.targetType && !value.targetId) {
      problems.push({
        path: ["targetId"],
        issue: "targetId is required when targetType is provided.",
      });
    }
    if (value.targetId && !value.targetType) {
      problems.push({
        path: ["targetType"],
        issue: "targetType is required when targetId is provided.",
      });
    }
    return problems.length > 0 ? problems : undefined;
  })
);
export const sendQqMessageOutputSchema = Schema.Struct({
  delivered: Schema.Boolean,
  messageId: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
  target: Schema.Struct({
    alias: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))),
    targetType: qqTargetTypeSchema,
    targetId: Schema.Trim.check(Schema.isMinLength(1)),
  }),
  deliveryMode: Schema.Literals(["active", "passive"]),
  messageType: Schema.Literals(["text"]),
  preview: Schema.Trim.check(Schema.isMinLength(1)),
});
export const sendQqMessageDef = toolDefinition({
  name: "send_qq_message",
  description:
    "Send a text message to a QQ single chat or QQ group through the configured QQ bot integration. Use targetAlias when available, or pass an explicit targetType plus targetId. eventId/msgId/msgSeq can be provided for passive reply delivery.",
  inputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(sendQqMessageInputSchema)),
  outputSchema: Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(sendQqMessageOutputSchema)),
});
export type QqMessagePayload = typeof qqMessagePayloadSchema.Type;
export type QqTargetType = typeof qqTargetTypeSchema.Type;
export type SendQqMessageInput = typeof sendQqMessageInputSchema.Type;
export type SendQqMessageOutput = typeof sendQqMessageOutputSchema.Type;
