import { createReminderDef, createScheduleDef, deleteScheduleDef, getScheduleDef, listSchedulesDef, updateScheduleDef } from "@neobuni/contracts";
import { createSchedule, getSchedule, listSchedules, deleteSchedule as removeSchedule, updateSchedule } from "@neobuni/db";
import { Effect } from "effect";

import { planScheduleCreateInput, planScheduleUpdateInput } from "../schedules/plan-schedule";
import { formatLocalDisplay } from "./datetime-utils";
import { appendToolEvent, attempt, defineTool, failNotFound } from "./execute-tool";
import { buildScheduleBlueprintFromCreateInput, mergeScheduleBlueprintForUpdate, normalizeScheduleBlueprint } from "./schedule-tool-blueprint";
import { getEffectiveToolTimezone } from "./time-context";
import type { ServerToolContext } from "./types";

type PersistedSchedule = Effect.Success<ReturnType<typeof listSchedules>>[number];

const statusRank: Record<PersistedSchedule["status"], number> = { active: 0, paused: 1, completed: 2, cancelled: 3 };

const matchesEnumFilter = <T extends string>(allowed: readonly T[] | undefined, value: T) => allowed === undefined || allowed.includes(value);

const isUpcomingSchedule = (schedule: PersistedSchedule, referenceNow: string) =>
  schedule.status === "active" && schedule.triggerAt !== null && Date.parse(schedule.triggerAt) >= Date.parse(referenceNow);

const compareSchedulesForDisplay = (left: PersistedSchedule, right: PersistedSchedule) => {
  if (left.triggerAt !== right.triggerAt) {
    if (left.triggerAt === null) {
      return 1;
    }
    if (right.triggerAt === null) {
      return -1;
    }
    return left.triggerAt.localeCompare(right.triggerAt);
  }
  if (left.status !== right.status) {
    return statusRank[left.status] - statusRank[right.status];
  }
  return right.updatedAt.localeCompare(left.updatedAt) || left.title.localeCompare(right.title);
};

const filterAndOrderSchedulesForTool = (input: {
  schedules: readonly PersistedSchedule[];
  filter: { types?: readonly PersistedSchedule["type"][]; statuses?: readonly PersistedSchedule["status"][]; upcomingOnly?: boolean; limit?: number };
  referenceNow: string;
}) => {
  const filtered = input.schedules.filter(
    (schedule) =>
      matchesEnumFilter(input.filter.types, schedule.type) &&
      matchesEnumFilter(input.filter.statuses, schedule.status) &&
      !(input.filter.upcomingOnly === true && !isUpcomingSchedule(schedule, input.referenceNow))
  );
  const ordered = [...filtered].sort(compareSchedulesForDisplay);
  return input.filter.limit === undefined ? ordered : ordered.slice(0, input.filter.limit);
};

const requireProfileSchedule = (context: ServerToolContext, scheduleId: string) =>
  getSchedule(scheduleId).pipe(
    Effect.flatMap((schedule) =>
      schedule && schedule.profileId === context.profileId ? Effect.succeed(schedule) : failNotFound("schedule", scheduleId, "Schedule not found.")
    )
  );

const createScheduleTool = (context: ServerToolContext) =>
  defineTool(
    context,
    createScheduleDef,
    Effect.fnUntraced(function* (input) {
      const blueprint = buildScheduleBlueprintFromCreateInput({ ...input, conversationId: context.conversationId });
      const planned = yield* attempt(() =>
        planScheduleCreateInput({
          schedule: {
            type: input.type,
            title: input.title,
            content: input.content ?? input.taskPrompt,
            triggerAt: input.triggerAt ?? null,
            cronExpr: input.cronExpr ?? null,
            timezone: input.timezone ?? context.profileTimezone ?? context.defaultTimezone,
            metadata: { source: "chat_tool", conversationId: context.conversationId, turnId: context.turnId },
            blueprint,
          },
          referenceNow: context.referenceNow,
        })
      );
      const schedule = yield* createSchedule(context.profileId, planned);
      yield* appendToolEvent(context, "schedule.created", { scheduleId: schedule.id, type: schedule.type, source: "chat_tool" });
      return {
        scheduleId: schedule.id,
        status: schedule.status,
        type: schedule.type,
        triggerAt: schedule.triggerAt,
        cronExpr: schedule.cronExpr,
        timezone: schedule.timezone,
        blueprint: normalizeScheduleBlueprint(schedule.blueprint) ?? blueprint,
      };
    })
  );

const createReminderTool = (context: ServerToolContext) =>
  defineTool(
    context,
    createReminderDef,
    Effect.fnUntraced(function* (input) {
      const triggerAt = new Date(input.triggerAt).toISOString();
      const timezone = getEffectiveToolTimezone({
        requestedTimezone: input.timezone,
        profileTimezone: context.profileTimezone,
        clientTimezone: context.clientTimezone,
        defaultTimezone: context.defaultTimezone,
      });
      const localDisplay = formatLocalDisplay(triggerAt, timezone);
      const schedule = yield* createSchedule(context.profileId, {
        type: "reminder",
        title: input.title,
        content: input.content,
        triggerAt,
        cronExpr: null,
        timezone,
        metadata: { source: "chat_tool", conversationId: context.conversationId, turnId: context.turnId, localDisplay },
        blueprint: {
          version: 1,
          prompt: [
            "At the scheduled time, send this reminder to the user.",
            `Title: ${input.title}`,
            `Reminder: ${input.content}`,
            context.conversationId
              ? `Deliver the reminder into conversation ${context.conversationId} using send_chat_message.`
              : "Use available delivery tools to send the reminder.",
          ].join("\n\n"),
          toolAllowlist: ["send_chat_message", "send_feishu_message"],
          maxSteps: 3,
          timeoutMs: 60_000,
          deliveryIntent: { conversationId: context.conversationId, channelTarget: null },
          input: { reminderTitle: input.title, reminderContent: input.content, localDisplay },
        },
      });
      yield* appendToolEvent(context, "schedule.created", { scheduleId: schedule.id, type: schedule.type, source: "chat_tool" });
      return {
        scheduleId: schedule.id,
        created: true,
        triggerAt: schedule.triggerAt ?? triggerAt,
        timezone: schedule.timezone,
        localDisplay,
        blueprint: normalizeScheduleBlueprint(schedule.blueprint),
        note: `Reminder created for ${localDisplay}`,
      };
    })
  );

const createDeleteScheduleTool = (context: ServerToolContext) =>
  defineTool(
    context,
    deleteScheduleDef,
    Effect.fnUntraced(function* (input) {
      const existing = yield* requireProfileSchedule(context, input.scheduleId);
      yield* removeSchedule(existing.id);
      yield* appendToolEvent(context, "schedule.deleted", { scheduleId: existing.id });
      return { scheduleId: existing.id, deleted: true };
    })
  );

const createGetScheduleTool = (context: ServerToolContext) =>
  defineTool(
    context,
    getScheduleDef,
    Effect.fnUntraced(function* (input) {
      const schedule = yield* requireProfileSchedule(context, input.scheduleId);
      yield* appendToolEvent(context, "tool.get_schedule", { scheduleId: schedule.id });
      return { ...schedule, blueprint: normalizeScheduleBlueprint(schedule.blueprint) };
    })
  );

const createUpdateScheduleTool = (context: ServerToolContext) =>
  defineTool(
    context,
    updateScheduleDef,
    Effect.fnUntraced(function* (input) {
      const existing = yield* requireProfileSchedule(context, input.scheduleId);
      const blueprint = mergeScheduleBlueprintForUpdate({ existing: existing.blueprint ?? null, update: input, context });
      const planned = yield* attempt(() =>
        planScheduleUpdateInput({
          current: existing,
          update: {
            type: input.type,
            title: input.title,
            content: input.content,
            triggerAt: input.triggerAt,
            cronExpr: input.cronExpr,
            timezone: input.timezone,
            status: input.status,
            metadata: existing.metadata,
            blueprint,
          },
          referenceNow: context.referenceNow,
        })
      );
      const schedule = yield* updateSchedule(input.scheduleId, planned);
      if (!schedule) {
        return yield* failNotFound("schedule", input.scheduleId, "Schedule not found.");
      }
      yield* appendToolEvent(context, "schedule.updated", { scheduleId: schedule.id });
      return { ...schedule, blueprint: normalizeScheduleBlueprint(schedule.blueprint) };
    })
  );

const createListSchedulesTool = (context: ServerToolContext) =>
  defineTool(
    context,
    listSchedulesDef,
    Effect.fnUntraced(function* (input) {
      const schedules = yield* listSchedules(context.profileId);
      const items = filterAndOrderSchedulesForTool({ schedules, filter: input, referenceNow: context.referenceNow }).map((schedule) => ({
        id: schedule.id,
        type: schedule.type,
        status: schedule.status,
        title: schedule.title,
        content: schedule.content,
        triggerAt: schedule.triggerAt,
        cronExpr: schedule.cronExpr,
        timezone: schedule.timezone,
        lastTriggeredAt: schedule.lastTriggeredAt,
        deliveredAt: schedule.deliveredAt,
        createdAt: schedule.createdAt,
        updatedAt: schedule.updatedAt,
      }));
      yield* appendToolEvent(context, "tool.list_schedules", {
        count: items.length,
        types: input.types ?? null,
        statuses: input.statuses ?? null,
        upcomingOnly: input.upcomingOnly ?? false,
        limit: input.limit ?? null,
      });
      return { referenceNow: context.referenceNow, count: items.length, items };
    })
  );

export {
  createDeleteScheduleTool,
  createGetScheduleTool,
  createListSchedulesTool,
  createReminderTool,
  createScheduleTool,
  createUpdateScheduleTool,
  filterAndOrderSchedulesForTool,
};
