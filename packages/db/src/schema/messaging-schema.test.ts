import { describe, expect, it } from "@effect/vitest";
import { getTableConfig } from "drizzle-orm/sqlite-core";
import { Effect } from "effect";

import { externalConversationBindingsTable } from "./external-conversation-bindings";
import { externalEventReceiptsTable } from "./external-event-receipts";
import { messagingIntegrationsTable } from "./messaging-integrations";
import { messagingTargetsTable } from "./messaging-targets";

const readIndexColumnName = (column: unknown) => {
  if (typeof column === "object" && column !== null && "name" in column && typeof column.name === "string") {
    return column.name;
  }

  return String(column);
};

const readIndexes = (table: Parameters<typeof getTableConfig>[0]) =>
  getTableConfig(table).indexes.map((index) => ({
    name: index.config.name,
    unique: index.config.unique,
    columns: index.config.columns.map(readIndexColumnName),
  }));

describe("messaging schema indexes", () => {
  it.effect("declares the integration uniqueness index", () =>
    Effect.sync(() => {
      expect(readIndexes(messagingIntegrationsTable)).toContainEqual({
        name: "messaging_integrations_profile_platform_idx",
        unique: true,
        columns: ["profile_id", "platform"],
      });
    })
  );

  it.effect("declares the target alias uniqueness index", () =>
    Effect.sync(() => {
      expect(readIndexes(messagingTargetsTable)).toContainEqual({
        name: "messaging_targets_profile_platform_alias_idx",
        unique: true,
        columns: ["profile_id", "platform", "alias"],
      });
    })
  );

  it.effect("declares the external conversation scope uniqueness index", () =>
    Effect.sync(() => {
      expect(readIndexes(externalConversationBindingsTable)).toContainEqual({
        name: "external_conversation_bindings_scope_idx",
        unique: true,
        columns: ["profile_id", "platform", "scope_type", "scope_key"],
      });
    })
  );

  it.effect("declares the external event receipt uniqueness index", () =>
    Effect.sync(() => {
      expect(readIndexes(externalEventReceiptsTable)).toContainEqual({
        name: "external_event_receipts_event_idx",
        unique: true,
        columns: ["profile_id", "platform", "event_id"],
      });
    })
  );
});
