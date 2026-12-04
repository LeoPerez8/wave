/// <reference types="node" />
import type { PlayEvent } from "@wave/core";
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  homeSections,
  mostPlayedList,
  recentlyAddedList,
  recentlyPlayedList,
  recordPlay,
} from "./playHistory.ts";
import { addTrack, openTestDatabase } from "./testDatabase.ts";

const play = (trackId: number, startedAt: number): PlayEvent => ({
  trackId: String(trackId),
  context: null,
  startedAt,
  listenedMs: 180_000,
  durationMs: 180_000,
  endReason: "completed",
  counted: true,
  source: "phone",
});

test("See all lists every album Recently Added and Recently Played hold, past the shelf's 12", async () => {
  const db = await openTestDatabase();
  const tracks = Array.from({ length: 15 }, (_, i) =>
    addTrack(db, { title: `Song ${i}`, album: `Album ${i}`, artist: "A", addedAt: i + 1 }),
  );
  // The first added is the latest played: it leads Recently Played.
  tracks.forEach((id, i) => recordPlay(db, play(id, 1_000 - i)));
  const albums = Array.from({ length: 15 }, (_, i) => `Album ${i}`);

  assert.equal(homeSections(db).recentlyAdded.length, 12);
  assert.deepEqual(
    recentlyAddedList(db).map((album) => album.title),
    [...albums].reverse(),
  );
  assert.equal(homeSections(db).recentlyPlayed.length, 12);
  assert.deepEqual(
    recentlyPlayedList(db).map((album) => album.title),
    albums,
  );
});

test("Most played lists every song, past Home's top ten, in play order", async () => {
  const db = await openTestDatabase();
  const tracks = Array.from({ length: 15 }, (_, i) =>
    addTrack(db, { title: `Song ${i}`, album: `Album ${i}`, artist: "A", addedAt: i + 1 }),
  );
  tracks.forEach((id, i) => {
    for (let playIndex = 0; playIndex <= i; playIndex++)
      recordPlay(db, play(id, i * 100 + playIndex));
  });

  assert.equal(homeSections(db).mostPlayed.length, 10);
  assert.deepEqual(
    mostPlayedList(db).map((row) => row.source === "library" && row.track.title),
    Array.from({ length: 15 }, (_, i) => `Song ${14 - i}`),
  );
});
