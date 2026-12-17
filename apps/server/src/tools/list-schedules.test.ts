import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";

import { filterAndOrderSchedulesForTool } from "./list-schedules";

type Schedules = Parameters<typeof filterAndOrderSchedulesForTool>[0]["schedules"];

const schedule = (overrides: Record<string, unknown> = {}) => ({
  id: "schedule-1",
  profileId: "profile-1",
  type: "reminder" as const,
  title: "Title",
  content: "Content",
  triggerAt: null,
  cronExpr: null,
  timezone: "Asia/Shanghai",
  status: "active" as const,
  lastTriggeredAt: null,
  deliveredAt: null,
  lastMaterializedAt: null,
  metadata: {},
  blueprint: null,
  createdAt: "2026-05-29T08:00:00.000Z",
  updatedAt: "2026-05-29T08:00:00.000Z",
  ...overrides,
});

describe("filterAndOrderSchedulesForTool", () => {
  it.effect("filters by type, status, and upcoming window without mutating input", () =>
    Effect.sync(() => {
      const schedules = [
        schedule({ id: "reminder-upcoming", triggerAt: "2026-05-29T10:00:00.000Z" }),
        schedule({ id: "alarm-upcoming", type: "alarm", triggerAt: "2026-05-29T09:30:00.000Z" }),
        schedule({ id: "reminder-paused", status: "paused", triggerAt: "2026-05-29T11:00:00.000Z" }),
        schedule({ id: "reminder-unscheduled" }),
      ] as unknown as Schedules;
      const result = filterAndOrderSchedulesForTool({
        schedules,
        filter: { types: ["reminder"], statuses: ["active"], upcomingOnly: true },
        referenceNow: "2026-05-29T09:00:00.000Z",
      });
      expect(result.map((item) => item.id)).toEqual(["reminder-upcoming"]);
      expect(schedules.map((item: { id: string }) => item.id)).toEqual(["reminder-upcoming", "alarm-upcoming", "reminder-paused", "reminder-unscheduled"]);
    })
  );

  it.effect("orders triggered schedules first by trigger time and places undated items later", () =>
    Effect.sync(() => {
      const result = filterAndOrderSchedulesForTool({
        schedules: [
          schedule({ id: "late", triggerAt: "2026-05-29T12:00:00.000Z" }),
          schedule({ id: "undated-newer", updatedAt: "2026-05-29T12:30:00.000Z" }),
          schedule({ id: "early", triggerAt: "2026-05-29T09:30:00.000Z" }),
          schedule({ id: "undated-older", updatedAt: "2026-05-29T07:30:00.000Z" }),
        ] as unknown as Schedules,
        filter: { limit: 3 },
        referenceNow: "2026-05-29T09:00:00.000Z",
      });
      expect(result.map((item) => item.id)).toEqual(["early", "late", "undated-newer"]);
    })
  );
});
