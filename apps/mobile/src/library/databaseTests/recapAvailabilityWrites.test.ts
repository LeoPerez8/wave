/**
 * #1622: Recap availability re-read the whole history on every history write, and a play kept
 * up to date writes every 15 s. These count what each write costs it: only the history page
 * the written play is on, with the answer a full read gives.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { PlayEvent } from "@wave/core";
import { availableRecaps, RECAP_MONTH_MINIMUM_MS } from "@wave/core";
import { createFastAgainFixture } from "@wave/client/testing/fastAgainFixture";

import { runTestSync } from "../../lib/steppedTesting.ts";
import { capGentleSteps } from "../../lib/stepped.ts";

capGentleSteps(512);

const CURRENT_ROOT = fileURLToPath(new URL("../../../../../", import.meta.url));

test("a play kept up to date re-reads only the history page it's on, with a full read's answer", async () => {
  const { createRecapReplay } = await import("../../../bench/fastAgain/recapReplay.ts");
  const fixture = await createFastAgainFixture();
  const replay = (await createRecapReplay(CURRENT_ROOT, fixture))!;
  const fullRead = () => availableRecaps(runTestSync(replay.store.countedListening), fixture.now);
  try {
    const home = replay.attach(false);
    replay.reset(true);
    home.setActive(true);
    await replay.drain();
    const pages = Math.ceil(fixture.playEvents / 512);
    assert.equal(replay.work.statements, pages, "the first read reads every page");
    assert.deepEqual(replay.get(), fullRead());

    // The journey's play: recorded, kept up to date every 15 s for 2 minutes, ended.
    const play: PlayEvent = {
      trackId: String(fixture.songIds[0]),
      context: null,
      startedAt: fixture.now - 3 * 60_000,
      listenedMs: 0,
      durationMs: 240_000,
      endReason: "interrupted",
      counted: false,
      source: "phone",
    };
    replay.reset(true);
    const id = runTestSync(replay.store.recordPlay(play));
    await replay.drain();
    for (let i = 1; i <= 8; i++) {
      const listenedMs = i * 15_000;
      runTestSync(
        replay.store.updatePlay(id, { ...play, listenedMs, counted: listenedMs > 15_000 }),
      );
      await replay.drain();
      assert.deepEqual(replay.get(), fullRead());
    }
    runTestSync(
      replay.store.endPlay(id, {
        ...play,
        listenedMs: 130_000,
        endReason: "completed",
        counted: true,
      }),
    );
    await replay.drain();
    assert.equal(replay.work.reads, 10, "each write still checks availability");
    assert.equal(replay.work.statements, 10, "each write re-reads only its play's page");
    assert.deepEqual(replay.get(), fullRead());

    // A play that makes a month of its own available changes the answer just as a full read does.
    const before = replay.get()!.length;
    const old = Date.UTC(2001, 0, 10);
    const longPlay = runTestSync(
      replay.store.recordPlay({ ...play, startedAt: old, listenedMs: 0, counted: false }),
    );
    runTestSync(
      replay.store.endPlay(longPlay, {
        ...play,
        startedAt: old,
        listenedMs: RECAP_MONTH_MINIMUM_MS,
        durationMs: RECAP_MONTH_MINIMUM_MS,
        endReason: "completed",
        counted: true,
      }),
    );
    replay.reset(true);
    await replay.drain();
    assert.equal(replay.work.statements, 1);
    assert.equal(replay.get()!.length, before + 1);
    assert.deepEqual(replay.get(), fullRead());

    // Removed, that play takes its month with it; Undo brings the month back.
    for (const [write, periods] of [
      [() => runTestSync(replay.store.removePlays([longPlay])), before],
      [() => runTestSync(replay.store.restorePlays([longPlay])), before + 1],
    ] as const) {
      replay.reset(true);
      write();
      await replay.drain();
      assert.equal(replay.work.statements, 1, "only the play's page is read again");
      assert.equal(replay.get()!.length, periods);
      assert.deepEqual(replay.get(), fullRead());
    }

    // Imported plays come after every play on record: the kept pages stay.
    replay.reset(true);
    runTestSync(
      replay.store.saveImportedPlays([
        { trackId: fixture.songIds[1]!, startedAt: fixture.now - 1 },
      ]),
    );
    await replay.drain();
    assert.equal(replay.work.statements, 1);
    assert.deepEqual(replay.get(), fullRead());
  } finally {
    replay.close();
    fixture.close();
  }
});
