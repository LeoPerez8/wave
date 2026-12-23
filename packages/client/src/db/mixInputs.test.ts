/// <reference types="node" />
/**
 * A kept Home mix build's reads of what a write touched (#1553) take any
 * number of songs or playlists: past SQLite's limit on bound values they
 * still give the result of reading just the matching ids.
 */
import { readPlaylistEntrySong, type PlayEvent, type YtAlbumSong } from "@wave/core";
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
import { sql } from "drizzle-orm";
import { createPlaylist, deletePlaylist } from "./playlists.ts";
import { addTrack, openTestDatabase, traceQueries } from "./testDatabase.ts";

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
  const read = traceQueries(db, () => mixPlaylistedRowsOf(db, [...many, playlistId]));
  assert.deepEqual(read.result, playlisted);
  assert.equal(read.queries.length, 1);

  // Repeated songs retain their first position and the most recent addition.
  const repeated = { source: "stream" as const, song: online(1) };
  db.run(
    sql`UPDATE playlist_items SET yt_song = (SELECT yt_song FROM playlist_items WHERE id = ${playlisted[0]!.id}), added_at = ${NOW + 1} WHERE id = ${playlisted[1]!.id}`,
  );
  const other = createPlaylist(db, "Other", [repeated], NOW + 2);
  const all = mixPlaylistedRowsOf(db, null);
  assert.deepEqual(
    all.map((row) => row.playlistId),
    [playlistId, other.playlistId],
  );
  assert.equal(all[0]?.id, playlisted[0]?.id);
  assert.equal(all[0]?.entry.addedAt, NOW + 1);
});

test("the playlists' entries read in blocks are those read a row each", async () => {
  const db = await openTestDatabase();
  let seed = 28;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const listed = (i: number) => ({
    title: `Listed "${i}" \\ ção\n`,
    artists: ["A", "B"],
    album: null,
    durationMs: null,
    artworkUrl: null,
  });
  const ids = Array.from(
    { length: 5 },
    (_, n) =>
      createPlaylist(
        db,
        `Playlist ${n}`,
        Array.from({ length: 90 }, () => {
          const i = random(60);
          const kind = random(6);
          if (kind === 0) return { source: "unsearched" as const, song: listed(i) };
          if (kind === 1)
            return {
              source: "unavailable" as const,
              song: { ...listed(i), reason: "notFound" as const },
            };
          return { source: "stream" as const, song: online(i) };
        }),
        NOW + n,
      ).playlistId,
  );
  const broken = ["", "null", "[]", "7", "{", "{}", '{"videoId":""}', '{"unavailable":"what"}'];
  broken.forEach((stored, i) =>
    db.run(sql`UPDATE playlist_items SET yt_song = ${stored} WHERE id = ${10 + i * 30}`),
  );
  db.run(sql`UPDATE playlist_items SET deleted = 1 WHERE id % 17 = 0`);
  db.run(sql`UPDATE playlist_items SET added_at = added_at + id % 7`);
  deletePlaylist(db, ids[3]!, NOW + 10);
  /** The read before: a row an entry, each song parsed alone. */
  const before = (picked: readonly number[] | null) =>
    db
      .all<{ id: number; playlistId: number; stored: string; addedAt: number }>(
        sql`SELECT min(pi.id) AS id, pi.playlist_id AS playlistId, pi.yt_song AS stored,
            max(pi.added_at) AS addedAt
          FROM playlist_items pi JOIN playlists p ON p.id = pi.playlist_id
          WHERE pi.yt_song IS NOT NULL AND NOT pi.deleted AND NOT p.deleted
          GROUP BY pi.playlist_id, pi.yt_song ORDER BY min(pi.id)`,
      )
      .flatMap(({ id, playlistId, stored, addedAt }) => {
        const song = readPlaylistEntrySong(stored);
        return song === null || (picked !== null && !picked.includes(playlistId))
          ? []
          : [{ id, playlistId, entry: { song, addedAt } }];
      });
  assert.ok(before(null).length > 150);
  assert.deepEqual(mixPlaylistedRowsOf(db, null), before(null));
  assert.deepEqual(mixPlaylistedRowsOf(db, [ids[1]!, ids[4]!]), before([ids[1]!, ids[4]!]));
  assert.deepEqual(mixPlaylistedRowsOf(db, [ids[3]!]), []);
});
