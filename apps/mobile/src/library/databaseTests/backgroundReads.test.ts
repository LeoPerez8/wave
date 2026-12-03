/**
 * #1652: a background job's Library read waits out a menu press before each of its JS steps; a
 * read nobody marked (the menu's own, a tap's screen) never waits.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as Effect from "effect/Effect";

import { loadLibraryStore, loadWorktreeModule } from "../../../bench/fastAgain/store.ts";
import { createFastAgainFixture } from "@wave/client/testing/fastAgainFixture";

const root = fileURLToPath(new URL("../../../../../", import.meta.url));

const settle = async () => {
  for (let at = 0; at < 30; at++) await new Promise((resolve) => setTimeout(resolve, 0));
};

test("a background job's read waits for the press to end; the menu's own read doesn't", async () => {
  const fixture = await createFastAgainFixture();
  const reads = await loadWorktreeModule<typeof import("../backgroundReads.ts")>(
    root,
    "apps/mobile/src/library/backgroundReads.ts",
  );
  let held = true;
  const waiting: (() => void)[] = [];
  reads.waitBackgroundReadsWith(() =>
    held ? new Promise<void>((resolve) => waiting.push(resolve)) : null,
  );
  try {
    const here = await loadLibraryStore(root, fixture.db);
    const away = await loadLibraryStore(root, fixture.db, { offThreadReads: true });
    await Effect.runPromise(away.startupUpkeep);
    const ids = fixture.songIds.slice(0, 40);
    const expected = Effect.runSync(here.songsByIds(ids));

    let jobDone = false;
    const job = Effect.runPromise(reads.asBackgroundReads(away.songsByIds(ids))).then((songs) => {
      jobDone = true;
      return songs;
    });
    await settle();
    assert.equal(jobDone, false, "the job's read waits while the finger is down");
    assert.ok(waiting.length > 0);

    // The menu's read, during the same press: it goes on, on a connection the job isn't parked on.
    assert.deepEqual(await Effect.runPromise(away.songsByIds(ids)), expected);
    assert.equal(jobDone, false);

    held = false;
    for (const resolve of waiting.splice(0)) resolve();
    assert.deepEqual(await job, expected);
  } finally {
    reads.waitBackgroundReadsWith(() => null);
  }
});
