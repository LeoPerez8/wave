import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CATALOG_MOST,
  CATALOG_UNSEEN_MS,
  radioCacheFresh,
  radioPagesTrim,
  readRadioPage,
  writeRadioPage,
} from "./index.ts";

test("a radio is fresh for less than seven days, using its read time alone", () => {
  const now = 10 * 86400000;
  assert.equal(radioCacheFresh(now - 7 * 86400000 + 1, now), true);
  assert.equal(radioCacheFresh(now - 7 * 86400000, now), false);
  assert.equal(radioCacheFresh(null, now), false);
  assert.equal(radioCacheFresh(NaN, now), false);
  assert.equal(radioCacheFresh(now + 1, now), false);
});

const cachedSong = (videoId: string) => ({
  videoId,
  title: "Song",
  artists: ["Artist"],
  album: null,
  albumId: null,
  durationMs: 1000,
  artworkUrl: null,
  explicit: false,
});

test("a stored radio page reads its readable songs in order and its continuation", () => {
  const stored = JSON.stringify({
    songs: [cachedSong("a"), { title: "No id" }, cachedSong("b")],
    continuation: "next",
  });
  assert.deepEqual(readRadioPage(stored), {
    songs: [cachedSong("a"), cachedSong("b")],
    continuation: "next",
  });
  assert.deepEqual(readRadioPage(JSON.stringify({ songs: [], continuation: 3 })), {
    songs: [],
    continuation: null,
  });
  assert.equal(readRadioPage("{broken"), null);
  assert.equal(readRadioPage(JSON.stringify({ continuation: "next" })), null);
});

test("a saved radio page leaves out music videos and reads back as it was", () => {
  const page = {
    songs: [cachedSong("a"), { ...cachedSong("video"), video: true }, cachedSong("b")],
    continuation: null,
  };
  const written = writeRadioPage(page);
  assert.equal(written.count, 2);
  assert.deepEqual(readRadioPage(written.stored), {
    songs: [cachedSong("a"), cachedSong("b")],
    continuation: null,
  });
});

const DAY = 86400000;
test("radios older than the catalog's unseen time leave the radio cache", () => {
  const now = 100 * DAY;
  assert.deepEqual(
    radioPagesTrim(
      [
        { id: "new", at: now, count: 3 },
        { id: "recent", at: now - CATALOG_UNSEEN_MS + 1, count: 3 },
        { id: "old", at: now - CATALOG_UNSEEN_MS, count: 3 },
      ],
      now,
    ),
    { remove: ["old"], trim: null },
  );
});

test("the radio cache keeps the newest radios' songs up to the catalog's most, cutting the one that crosses it", () => {
  const now = 100 * DAY;
  assert.deepEqual(
    radioPagesTrim(
      [
        { id: "new", at: now, count: 1 },
        { id: "middle", at: now - 1, count: CATALOG_MOST - 1 },
        { id: "older", at: now - 2, count: 4 },
        { id: "oldest", at: now - 3, count: 1 },
      ],
      now,
    ),
    { remove: ["older", "oldest"], trim: null },
  );
  assert.deepEqual(
    radioPagesTrim(
      [
        { id: "new", at: now, count: 1 },
        { id: "old", at: now - 1, count: CATALOG_MOST },
        { id: "empty", at: now - 2, count: 0 },
      ],
      now,
    ),
    { remove: ["empty"], trim: { id: "old", count: CATALOG_MOST - 1 } },
  );
  assert.deepEqual(radioPagesTrim([{ id: "a", at: now, count: 2 }], now), {
    remove: [],
    trim: null,
  });
});
