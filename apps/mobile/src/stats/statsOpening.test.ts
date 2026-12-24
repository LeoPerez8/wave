import assert from "node:assert/strict";
import { test } from "node:test";
import { stagedMounts } from "@wave/core";

import { loadWithStubs } from "../perf/renderHarness.ts";

// Stats' first frame mounted all ten Top albums and Top artists, far under the screen, and only
// three of the songs on it (#2691). It mounts what starts on screen: the Recaps, the period tabs
// and the Top songs in sight.

const [{ statsOpening }] = await loadWithStubs<[typeof import("./statsOpening.ts")]>(
  [import.meta.resolve("./statsOpening.ts")],
  {},
);

/** A 914 dp window under a 104 dp header, as on the emulator. */
const SHOWN = {
  viewport: 810,
  fontScale: 1,
  recaps: true,
  songs: 10,
  albums: 10,
  artists: 10,
  genres: 5,
};
const first = (shown: Parameters<typeof statsOpening>[0]) =>
  stagedMounts({ estimates: statsOpening(shown).estimates, viewport: shown.viewport })[0];

test("the first frame holds the Recaps, the tabs and the songs in sight", () => {
  const opening = statsOpening(SHOWN);
  assert.equal(opening.estimates.length, 6);
  assert.equal(first(SHOWN), 3);
  // Top songs' first row sits 317 dp under the header, measured on the emulator.
  assert.equal(opening.songRows, Math.ceil((810 - 317) / 56));
});

test("a short ranking lets the sections after it in", () => {
  assert.equal(first({ ...SHOWN, songs: 2 }), 4);
  assert.equal(first({ ...SHOWN, songs: 2, albums: 1 }), 5);
});

test("sections that aren't drawn take no place", () => {
  const none = { recaps: false, songs: undefined, albums: undefined, artists: 0, genres: 0 };
  assert.equal(statsOpening({ ...SHOWN, ...none }).estimates.length, 1);
  assert.equal(statsOpening({ ...SHOWN, ...none, songs: 0 }).estimates.length, 2);
  assert.ok(statsOpening({ ...SHOWN, recaps: false }).songRows > statsOpening(SHOWN).songRows);
});

test("larger text fits fewer rows, and a tiny window still draws one", () => {
  assert.ok(statsOpening({ ...SHOWN, fontScale: 2 }).songRows < statsOpening(SHOWN).songRows);
  assert.equal(statsOpening({ ...SHOWN, viewport: 100 }).songRows, 1);
});
