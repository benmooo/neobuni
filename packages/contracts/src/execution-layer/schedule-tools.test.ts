import { describe, expect, test } from "@effect/vitest";
import { Schema } from "effect";
import { createScheduleInputSchema } from "./create-schedule";
import { updateScheduleInputSchema } from "./update-schedule";

const parse = Schema.decodeUnknownSync;
describe("schedule tool contracts", () => {
  test("strips the legacy feishuTargetAlias field from create_schedule input", () => {
    const parsed = parse(createScheduleInputSchema)({
      title: "Daily reflection",
      taskPrompt: "Generate the report and send it to the configured channel.",
      feishuTargetAlias: "legacy-feishu-room",
      channelTarget: {
        platform: "discord",
        targetAlias: "ops-room",
        targetId: null,
      },
    });
    expect(parsed).not.toHaveProperty("feishuTargetAlias");
    expect(parsed.channelTarget).toEqual({
      platform: "discord",
      targetAlias: "ops-room",
      targetId: null,
    });
  });
  test("strips the legacy feishuTargetAlias field from update_schedule input", () => {
    const parsed = parse(updateScheduleInputSchema)({
      scheduleId: "schedule-1",
      feishuTargetAlias: "legacy-feishu-room",
      channelTarget: {
        platform: "telegram",
        targetAlias: "friends-group",
        targetId: null,
      },
    });
    expect(parsed).not.toHaveProperty("feishuTargetAlias");
    expect(parsed.channelTarget).toEqual({
      platform: "telegram",
      targetAlias: "friends-group",
      targetId: null,
    });
  });
});
