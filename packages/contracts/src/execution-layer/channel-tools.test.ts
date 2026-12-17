import { describe, expect, test } from "@effect/vitest";
import { Schema } from "effect";
import { scheduleDeliveryIntentSchema } from "./schedule";
import { sendChannelMessageInputSchema } from "./send-channel-message";

const parse = Schema.decodeUnknownSync;
describe("channel delivery contracts", () => {
  test("parses a schedule delivery intent with a generic channel target", () => {
    const parsed = parse(scheduleDeliveryIntentSchema)({
      conversationId: null,
      channelTarget: {
        platform: "telegram",
        targetAlias: "friends-group",
        targetId: null,
      },
    });
    expect(parsed.channelTarget?.platform).toBe("telegram");
  });
  test("allows send_channel_message inputs to rely on runtime target resolution", () => {
    const message = { type: "text", text: "hello" };
    expect(parse(sendChannelMessageInputSchema)({ message })).toEqual({
      message,
    });
    expect(
      parse(sendChannelMessageInputSchema)({
        targetAlias: "friends-room",
        message,
      })
    ).toEqual({
      targetAlias: "friends-room",
      message,
    });
  });
});
