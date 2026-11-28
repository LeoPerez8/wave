/// <reference types="node" />
/**
 * A kept Home mix build's reads of what a write touched (#1553) take any
 * number of songs or playlists: past SQLite's limit on bound values they
 * read in runs, and give what a read of the same ids in one go gives.
 */
import type { PlayEvent, YtAlbumSong } from "@wave/core";
import assert from "node:assert/strict";
import { test } from "node:test";

import { relinkCredits, creditSplits } from "./credits.ts";
import {
  mixCreditsOf,
  mixPlayedRecordingKeysOf,
  mixPlaylistedRowsOf,
  mixPlayTotalsOf,
} from "./mixInputs.ts";
import { recordPlay } from "./playHistory.ts";
import { createPlaylist } from "./playlists.ts";
import { addTrack, openTestDatabase } from "./testDatabase.ts";

const NOW = Date.UTC(2026, 10, 28, 12);

const play = (trackId: string, startedAt: number): PlayEvent => ({
  trackId,
  context: null,
  startedAt,
  listenedMs: 180_000,
  durationMs: 200_000,
  endReason: "completed",
  counted: true,
  source: "phone",
});

const online = (i: number): YtAlbumSong => ({
  videoId: `yt-${i}`,
  title: `Streamed ${i}`,
  artists: ["Online Artist"],
  album: "Online Album",
  albumId: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});

/** More ids than SQLite binds in one statement, none of them a real row. */
const many = Array.from({ length: 40_000 }, (_, i) => 1_000_000 + i);

test("the reads of what a write touched take more ids than one statement binds", async () => {
  const db = await openTestDatabase();
  const solo = addTrack(db, { title: "Solo", artist: "A", album: "First" });
  const duet = addTrack(db, { title: "Duet", artist: "A & B", album: "First" });
  relinkCredits(db, creditSplits());
  recordPlay(db, play(String(solo), NOW - 1000));
  recordPlay(db, play(String(duet), NOW - 2000));
  recordPlay(db, play(String(duet), NOW - 500));
  const { playlistId } = createPlaylist(
    db,
    "Streamed",
    [online(1), online(2)].map((song) => ({ source: "stream" as const, song })),
    NOW,
  );
  const songs = [duet, solo];
  const songsAndMore = [...many.slice(0, 20_000), duet, ...many.slice(20_000), solo];

  const totals = mixPlayTotalsOf(db, NOW, songs);
  assert.equal(totals.length, 2);
  assert.deepEqual(mixPlayTotalsOf(db, NOW, songsAndMore), totals);
  const keys = mixPlayedRecordingKeysOf(db, songs);
  assert.ok(keys.length > 0);
  assert.deepEqual(mixPlayedRecordingKeysOf(db, songsAndMore).sort(), [...keys].sort());
  const credits = mixCreditsOf(db, songs);
  assert.equal(credits.length, 2);
  assert.deepEqual(mixCreditsOf(db, songsAndMore), credits);
  const playlisted = mixPlaylistedRowsOf(db, [playlistId]);
  assert.equal(playlisted.length, 2);
  assert.deepEqual(mixPlaylistedRowsOf(db, [...many, playlistId]), playlisted);
});
