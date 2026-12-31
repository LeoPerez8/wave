import assert from "node:assert/strict";
import { test } from "node:test";

import { albumSongPlace, type AlbumRowPlaces } from "./albumLandingPlace.ts";

const page: AlbumRowPlaces = {
  start: 300,
  heights: [48, 48, 56],
  top: 80,
  bottom: 680,
  left: 68,
  right: 300,
  line: 20,
  raised: 9,
};

test("the title lands on its row, on the line it shares with a credit", () => {
  // The row spans 396 to 452: its middle is 424.
  assert.deepEqual(albumSongPlace(page), {
    at: { left: 68, right: 300, top: 405, bottom: 425 },
    opacity: 1,
  });
  assert.equal(albumSongPlace({ ...page, heights: [48], raised: 0 }).at.top, 314);
});

test("a song further down goes to the foot of what shows and fades there", () => {
  const far = albumSongPlace({ ...page, heights: Array.from({ length: 12 }, () => 48) });
  assert.equal(far.at.top, 680);
  assert.equal(far.opacity, 0);
});

test("on a page scrolled past it, it leaves over the top", () => {
  const passed = albumSongPlace({ ...page, start: -200 });
  assert.equal(passed.at.bottom, 80);
  assert.equal(passed.opacity, 0);
});

test("before the songs are read it heads down, where most of them are", () => {
  const { at, opacity } = albumSongPlace({ ...page, heights: [] });
  assert.equal(at.top, 680);
  assert.equal(opacity, 0);
});
