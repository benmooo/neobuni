import { makeEvent } from "@neobuni/core";
import { Effect } from "effect";

import { runQueryMap, runWrite } from "../repo-helpers";
import { eventsTable } from "../schema";
import { encodeJson, jsonRecordSchema, parseJson } from "../schema-codec";

const createEventRecord = makeEvent();

const toEvent = (row: typeof eventsTable.$inferSelect) => ({
  id: row.id,
  profileId: row.profileId,
  type: row.type,
  payload: parseJson(jsonRecordSchema, row.payloadJson, {}),
  createdAt: row.createdAt,
});

const listEvents = (profileId: string) =>
  runQueryMap(
    "listEvents",
    (db) =>
      db.query.eventsTable.findMany({
        where: { profileId },
        orderBy: { createdAt: "desc" },
      }),
    toEvent
  );

const appendEvent = (profileId: string, type: string, payload: Record<string, unknown>) =>
  Effect.gen(function* () {
    const record = {
      ...createEventRecord({ profileId, type, payload }),
      payloadJson: encodeJson(jsonRecordSchema, payload),
    };
    yield* runWrite("appendEvent", (db) => db.insert(eventsTable).values(record));
    return {
      id: record.id,
      profileId: record.profileId,
      type: record.type,
      payload,
      createdAt: record.createdAt,
    };
  });

export { appendEvent, listEvents };
