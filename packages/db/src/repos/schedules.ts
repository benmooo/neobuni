import { scheduleStatusSchema, scheduleTypeSchema } from "@neobuni/contracts";
import { makeSchedule } from "@neobuni/core";
import { and, asc, eq, lte } from "drizzle-orm";
import { Effect } from "effect";

import { runQueryFirstMap, runQueryMap, runWrite } from "../repo-helpers";
import { schedulesTable } from "../schema";
import { decodeValue, encodeJson, jsonRecordSchema, nullableJsonRecordSchema, parseJson } from "../schema-codec";

const createScheduleRecord = makeSchedule();
const toSchedule = (row: typeof schedulesTable.$inferSelect) => {
  const { metadataJson, blueprintJson, type, status, ...rest } = row;
  return {
    ...rest,
    type: decodeValue(scheduleTypeSchema, type),
    status: decodeValue(scheduleStatusSchema, status),
    metadata: parseJson(jsonRecordSchema, metadataJson, {}),
    blueprint: parseJson(nullableJsonRecordSchema, blueprintJson, null),
  };
};

const listSchedules = (profileId: string) =>
  runQueryMap(
    "listSchedules",
    (db) =>
      db.query.schedulesTable.findMany({
        where: { profileId },
        orderBy: { updatedAt: "desc" },
      }),
    toSchedule
  );

const listDueSchedules = (profileId: string, input: { nowIso: string; limit: number }) =>
  runQueryMap(
    "listDueSchedules",
    (db) =>
      db
        .select()
        .from(schedulesTable)
        .where(and(eq(schedulesTable.profileId, profileId), eq(schedulesTable.status, "active"), lte(schedulesTable.triggerAt, input.nowIso)))
        .orderBy(asc(schedulesTable.triggerAt), asc(schedulesTable.createdAt))
        .limit(input.limit),
    toSchedule
  );

const getSchedule = (scheduleId: string) =>
  runQueryFirstMap("getSchedule", (db) => db.select().from(schedulesTable).where(eq(schedulesTable.id, scheduleId)).limit(1), toSchedule);

const createSchedule = (
  profileId: string,
  input: {
    type: "reminder" | "alarm" | "monitor";
    title: string;
    content: string;
    triggerAt: string | null;
    cronExpr: string | null;
    timezone: string;
    metadata: Record<string, unknown>;
    blueprint?: Record<string, unknown> | null;
  }
) =>
  Effect.gen(function* () {
    const blueprint = input.blueprint ?? null;
    const record = {
      ...createScheduleRecord({
        profileId,
        type: input.type,
        title: input.title,
        content: input.content,
        triggerAt: input.triggerAt,
        cronExpr: input.cronExpr,
        timezone: input.timezone,
        metadata: input.metadata,
        blueprint,
      }),
      metadataJson: encodeJson(jsonRecordSchema, input.metadata),
      blueprintJson: encodeJson(nullableJsonRecordSchema, blueprint),
    };
    yield* runWrite("createSchedule", (db) => db.insert(schedulesTable).values(record));
    return toSchedule(record);
  });

const updateSchedule = (
  scheduleId: string,
  input: Partial<{
    type: "reminder" | "alarm" | "monitor";
    title: string;
    content: string;
    triggerAt: string | null;
    cronExpr: string | null;
    timezone: string;
    status: "active" | "paused" | "completed" | "cancelled";
    lastTriggeredAt: string | null;
    deliveredAt: string | null;
    lastMaterializedAt: string | null;
    metadata: Record<string, unknown>;
    blueprint: Record<string, unknown> | null;
  }>
) =>
  runQueryFirstMap(
    "updateSchedule",
    (db) => {
      const { metadata, blueprint, ...fields } = input;
      return db
        .update(schedulesTable)
        .set({
          ...fields,
          metadataJson: metadata === undefined ? undefined : encodeJson(jsonRecordSchema, metadata),
          blueprintJson: blueprint === undefined ? undefined : encodeJson(nullableJsonRecordSchema, blueprint),
          updatedAt: new Date().toISOString(),
        })
        .where(eq(schedulesTable.id, scheduleId))
        .returning();
    },
    toSchedule
  );

const deleteSchedule = (scheduleId: string) =>
  runWrite("deleteSchedule", (db) => db.delete(schedulesTable).where(eq(schedulesTable.id, scheduleId))).pipe(Effect.as({ deleted: true }));

export { createSchedule, deleteSchedule, getSchedule, listDueSchedules, listSchedules, updateSchedule };
