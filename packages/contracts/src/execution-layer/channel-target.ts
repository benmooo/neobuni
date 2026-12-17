import { Effect, Schema } from "effect";

export const channelPlatformSchema = Schema.Literals(["discord", "telegram", "feishu", "qq"]);
export const channelTargetSchema = Schema.Struct({
  platform: channelPlatformSchema,
  targetAlias: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
  targetId: Schema.NullOr(Schema.Trim.check(Schema.isMinLength(1))).pipe(Schema.withDecodingDefault(Effect.succeed(null))),
}).check(
  Schema.makeFilter((value) =>
    value.targetAlias !== null || value.targetId !== null
      ? undefined
      : {
          path: ["targetAlias"],
          issue: "Either targetAlias or targetId is required.",
        }
  )
);
export type ChannelPlatform = typeof channelPlatformSchema.Type;
export type ChannelTarget = typeof channelTargetSchema.Type;
