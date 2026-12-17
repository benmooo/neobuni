import { expect, layer } from "@effect/vitest";
import { Effect } from "effect";

import { resetTables, seedTestProfile, testDatabaseLayer } from "../testing/test-database";
import { createConversation, getConversation, listConversations } from "./conversations";

const reset = () => resetTables("conversations", "profiles", "`user`");
const seed = () =>
  seedTestProfile({
    userName: "Conversations Test User",
    email: "conversations-test@example.com",
    profileName: "Conversations Test Profile",
  });

layer(testDatabaseLayer("conversations"))("conversations repo", (it) => {
  it.effect("hides internal conversations from default reads", () =>
    Effect.gen(function* () {
      yield* reset();
      yield* seed();
      const hiddenConversation = yield* createConversation("profile-1", {
        title: "[telegram] -1001234567890",
        modelKey: "default",
        hidden: true,
      });
      const visibleConversation = yield* createConversation("profile-1", {
        title: "Visible Chat",
        modelKey: "default",
      });
      const visibleList = yield* listConversations("profile-1");
      const hiddenByDefault = yield* getConversation(hiddenConversation.id);
      const hiddenIncluded = yield* getConversation(hiddenConversation.id, {
        includeHidden: true,
      });
      const fullList = yield* listConversations("profile-1", { includeHidden: true });
      expect(visibleList.some((item) => item.id === visibleConversation.id)).toBe(true);
      expect(visibleList.some((item) => item.id === hiddenConversation.id)).toBe(false);
      expect(hiddenByDefault).toBeNull();
      expect(hiddenIncluded).toMatchObject({ id: hiddenConversation.id, hidden: true });
      expect(fullList.some((item) => item.id === hiddenConversation.id)).toBe(true);
    })
  );
});
