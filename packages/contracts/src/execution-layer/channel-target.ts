import * as k from "./schema-kit";
export const channelPlatformSchema = k.csv("discord,telegram,feishu,qq");
export const channelTargetSchema = k.issues(
  {
    platform: channelPlatformSchema,
    targetAlias: k.dflt(k.nul(k.t()), null),
    targetId: k.dflt(k.nul(k.t()), null),
  },
  (value) =>
    value.targetAlias !== null || value.targetId !== null
      ? undefined
      : {
          path: ["targetAlias"],
          issue: "Either targetAlias or targetId is required.",
        }
);
export type ChannelPlatform = k.Infer<typeof channelPlatformSchema>;
export type ChannelTarget = k.Infer<typeof channelTargetSchema>;
