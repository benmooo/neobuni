import type { ChannelPlatform, ListChannelTargetsOutput, SendChannelMessageInput, SendChannelMessageOutput } from "@neobuni/contracts";
import { Context, Effect, Layer } from "effect";

import { DiscordService } from "./discord";
import { FeishuService } from "./feishu";
import { failIntegration, type ServiceError } from "./internal";
import { QqService } from "./qq";
import { TelegramService } from "./telegram";

type ChannelTargetRecord = ListChannelTargetsOutput["items"][number];
interface MessagingServiceShape {
  findMatchingConfiguredTarget: (input: {
    profileId: string;
    platform?: ChannelPlatform;
    targetAlias?: string;
    targetId?: string;
  }) => Effect.Effect<ChannelTargetRecord | null, ServiceError>;
  listChannelTargets: (profileId: string, platform?: ChannelPlatform) => Effect.Effect<ListChannelTargetsOutput, ServiceError>;
  sendChannelMessage: (profileId: string, input: SendChannelMessageInput) => Effect.Effect<SendChannelMessageOutput, ServiceError>;
}

const makeMessagingService = (
  discord: DiscordService["Service"],
  feishu: FeishuService["Service"],
  qq: QqService["Service"],
  telegram: TelegramService["Service"]
) => {
  const feishuTargets = Effect.fnUntraced(function* (profileId: string) {
    const config = yield* feishu.getEffectiveConfig(profileId);
    return config.targets
      .filter((target) => target.enabled)
      .map((target) => ({
        platform: "feishu" as const,
        targetAlias: target.alias,
        targetId: target.receiveId,
        label: target.label.trim().length > 0 ? target.label : null,
      }));
  });
  const qqTargets = Effect.fnUntraced(function* (profileId: string) {
    const config = yield* qq.getEffectiveConfig(profileId);
    return config.targets
      .filter((target) => target.enabled)
      .map((target) => ({
        platform: "qq" as const,
        targetAlias: target.alias,
        targetId: target.targetId,
        label: target.label.trim().length > 0 ? target.label : null,
      }));
  });

  const listChannelTargets = Effect.fnUntraced(function* (profileId: string, platform?: ChannelPlatform) {
    const items =
      platform === "discord"
        ? yield* discord.listTargets(profileId)
        : platform === "feishu"
          ? yield* feishuTargets(profileId)
          : platform === "qq"
            ? yield* qqTargets(profileId)
            : platform === "telegram"
              ? yield* telegram.listTargets(profileId)
              : yield* Effect.all([discord.listTargets(profileId), telegram.listTargets(profileId), feishuTargets(profileId), qqTargets(profileId)], {
                  concurrency: "unbounded",
                }).pipe(Effect.map((groups) => groups.flat()));
    return { count: items.length, items };
  });

  const findMatchingConfiguredTarget = Effect.fnUntraced(function* (input: {
    profileId: string;
    platform?: ChannelPlatform;
    targetAlias?: string;
    targetId?: string;
  }) {
    const targets = yield* listChannelTargets(input.profileId, input.platform);
    const matched = targets.items.filter(
      (target) =>
        (input.targetAlias === undefined || target.targetAlias === input.targetAlias) && (input.targetId === undefined || target.targetId === input.targetId)
    );
    if (matched.length === 1) {
      return matched[0] ?? null;
    }
    if (matched.length > 1) {
      return yield* failIntegration(
        "messaging",
        "findMatchingConfiguredTarget",
        "Multiple channel targets matched. Pass a platform or a more specific target alias."
      );
    }
    return null;
  });

  const sendChannelMessage = Effect.fnUntraced(function* (
    profileId: string,
    input: SendChannelMessageInput
  ): Effect.fn.Return<SendChannelMessageOutput, ServiceError> {
    if (input.platform === "discord") {
      return yield* discord.sendMessage(profileId, input);
    }
    if (input.platform === "telegram") {
      return yield* telegram.sendMessage(profileId, input);
    }
    const selection = yield* findMatchingConfiguredTarget({
      profileId,
      platform: input.platform,
      targetAlias: input.targetAlias,
      targetId: input.targetId,
    });
    if (!selection) {
      return yield* failIntegration("messaging", "sendChannelMessage", "No configured channel target matched the request.");
    }
    if (selection.platform === "discord") {
      return yield* discord.sendMessage(profileId, {
        targetAlias: selection.targetAlias ?? undefined,
        targetId: selection.targetId ?? undefined,
        message: input.message,
      });
    }
    if (selection.platform === "telegram") {
      return yield* telegram.sendMessage(profileId, {
        targetAlias: selection.targetAlias ?? undefined,
        targetId: selection.targetId ?? undefined,
        message: input.message,
      });
    }
    if (selection.platform === "feishu") {
      const result = yield* feishu.sendMessage(profileId, {
        targetAlias: selection.targetAlias ?? undefined,
        message: { type: "text", text: input.message.text },
      });
      return {
        delivered: result.delivered,
        messageId: result.messageId,
        preview: result.preview,
        target: { platform: "feishu", targetAlias: result.target.alias, targetId: result.target.receiveId },
      };
    }
    if (selection.platform === "qq") {
      const result = yield* qq.sendMessage(profileId, {
        targetAlias: selection.targetAlias ?? undefined,
        message: { type: "text", text: input.message.text },
      });
      return {
        delivered: result.delivered,
        messageId: result.messageId,
        preview: result.preview,
        target: { platform: "qq", targetAlias: result.target.alias, targetId: result.target.targetId },
      };
    }
    return yield* failIntegration("messaging", "sendChannelMessage", "No channel delivery implementation matched the request.");
  });

  return MessagingService.of({ findMatchingConfiguredTarget, listChannelTargets, sendChannelMessage });
};

export class MessagingService extends Context.Service<MessagingService, MessagingServiceShape>()("@neobuni/server/integrations/MessagingService") {
  static readonly layer = Layer.effect(
    MessagingService,
    Effect.gen(function* () {
      return makeMessagingService(yield* DiscordService, yield* FeishuService, yield* QqService, yield* TelegramService);
    })
  );
}

export type { MessagingServiceShape };
export type MessagingServiceError = ServiceError;
