import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as Effect from "effect/Effect";
import { openTestDatabase, closeTestDatabase } from "@wave/client/testing";
import { loadLibraryStore } from "../../../bench/fastAgain/store.ts";

const root = fileURLToPath(new URL("../../../../../", import.meta.url));

test("interrupting a Magic Queue while it waits for a free turn drops its progress", async () => {
  const db = await openTestDatabase();
  try {
    const store = await loadLibraryStore(root, db);
    const controller = new AbortController();
    let turns = 0;
    let updates = 0;
    const work = store.classifyRadioGenres({
      opening: [],
      reserve: [],
      enabled: () => true,
      turn: async () => {
        turns++;
        controller.abort();
      },
      progress: () => {
        updates++;
      },
    });
    await assert.rejects(Effect.runPromise(work, { signal: controller.signal }));
    assert.equal(turns, 1);
    assert.equal(updates, 0);
  } finally {
    closeTestDatabase(db);
  }
});
