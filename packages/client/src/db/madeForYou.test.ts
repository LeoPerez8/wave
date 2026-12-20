import assert from "node:assert/strict";
import { test } from "node:test";

import { sql } from "drizzle-orm";

import { listSongs } from "./libraryQueries.ts";
import {
  albumsSongs,
  madeForYouListening,
  madeForYouRows,
  oldestCountedPlayAt,
  songsAddedSince,
  throwbackPlays,
} from "./madeForYou.ts";
import { linkFileSongs } from "./songs.ts";
import {
  addMissingSong,
  addTrack,
  openTestDatabase,
  star,
  type TestDatabase,
} from "./testDatabase.ts";

test("Just arrived reads the songs added from a moment on, as the song list has them", async () => {
  const db = await openTestDatabase();
  const old = addTrack(db, { title: "Old", album: "Before", artist: "Someone" });
  const fresh = addTrack(db, { title: "Fresh", album: "After", artist: "Someone" });
  db.run(sql`UPDATE tracks SET added_at = 1000 WHERE id = ${old}`);
  db.run(sql`UPDATE tracks SET added_at = 5000 WHERE id = ${fresh}`);
  const read = songsAddedSince(db, 5000);
  assert.deepEqual(
    read.map((song) => song.id),
    [fresh],
  );
  assert.deepEqual(
    read[0],
    listSongs(db).find((song) => song.id === fresh),
  );
  assert.deepEqual(
    songsAddedSince(db, 1000)
      .map((song) => song.id)
      .sort(),
    [old, fresh].sort(),
  );
});

test("New releases for you reads each Library album's songs in album order", async () => {
  const db = await openTestDatabase();
  const second = addTrack(db, {
    title: "Second",
    album: "Release",
    artist: "Someone",
    trackNumber: 2,
  });
  const first = addTrack(db, {
    title: "First",
    album: "Release",
    artist: "Someone",
    trackNumber: 1,
  });
  const other = addTrack(db, { title: "Elsewhere", album: "Other", artist: "Someone" });
  const albumOf = (id: number) => listSongs(db).find((song) => song.id === id)!.albumId;
  const read = albumsSongs(db, [albumOf(first)]);
  assert.deepEqual([...read.keys()], [albumOf(first)]);
  assert.deepEqual(
    read.get(albumOf(first))!.map((song) => song.id),
    [first, second],
  );
  assert.deepEqual(
    read.get(albumOf(first))![0],
    listSongs(db).find((song) => song.id === first),
  );
  assert.equal(read.has(albumOf(other)), false);
  assert.equal(albumsSongs(db, []).size, 0);
});

const DAY = 86_400_000;
const TODAY = 400 * DAY;
const FORGOTTEN_BEFORE = TODAY - 180 * DAY;

const play = (
  db: TestDatabase,
  trackId: number,
  startedAt: number,
  options: { readonly counted?: boolean; readonly imported?: boolean } = {},
) =>
  db.run(sql`INSERT INTO play_events (track_id, started_at, listened_ms, duration_ms, end_reason,
      counted, source, imported_from)
    VALUES (${trackId}, ${startedAt}, 180000, 180000, 'completed', ${options.counted === false ? 0 : 1},
      'phone', ${options.imported === true ? "blackplayer" : null})`);

test("Made for you's listening read has each song's latest counted play, its star and whether it was counted before today", async () => {
  const db = await openTestDatabase();
  const song = (title: string) => addTrack(db, { title, artist: "Someone", addedAt: 7 });
  const never = song("Never");
  const skipped = song("Skipped");
  const firstToday = song("First today");
  const againToday = song("Again today");
  const forgotten = song("Forgotten");
  const remembered = song("Remembered");
  const imported = song("Imported");
  const missing = addMissingSong(db, { title: "Missing", artist: "Someone" });
  linkFileSongs(db, [
    never,
    skipped,
    firstToday,
    againToday,
    forgotten,
    remembered,
    imported,
    missing,
  ]);
  play(db, skipped, TODAY - DAY, { counted: false });
  play(db, firstToday, TODAY + 1000);
  play(db, againToday, TODAY - 2 * DAY);
  play(db, againToday, TODAY + 2000);
  star(db, forgotten, 10 * DAY);
  play(db, forgotten, FORGOTTEN_BEFORE - DAY);
  star(db, remembered, 10 * DAY);
  play(db, remembered, TODAY - 3 * DAY);
  star(db, imported, TODAY - DAY);
  play(db, imported, 20 * DAY, { imported: true });

  const read = new Map(
    madeForYouListening(db, TODAY, FORGOTTEN_BEFORE).map((row) => [row.id, row]),
  );
  const key = (id: number) =>
    db.get<{ key: string | null }>(sql`SELECT recording_key AS "key" FROM tracks WHERE id = ${id}`)
      .key;
  assert.deepEqual(read.get(never), {
    id: never,
    addedAt: 7,
    recordingKey: key(never),
    lastCountedAt: null,
    countedBeforeToday: false,
    starredAt: null,
  });
  // A play that didn't count is no play (Stats' rule).
  assert.equal(read.get(skipped)?.lastCountedAt, null);
  assert.deepEqual(
    [read.get(firstToday)?.lastCountedAt, read.get(firstToday)?.countedBeforeToday],
    [TODAY + 1000, false],
  );
  assert.deepEqual(
    [read.get(againToday)?.lastCountedAt, read.get(againToday)?.countedBeforeToday],
    [TODAY + 2000, true],
  );
  assert.deepEqual(
    [read.get(forgotten)?.lastCountedAt, read.get(forgotten)?.starredAt],
    [FORGOTTEN_BEFORE - DAY, 10 * DAY],
  );
  // Imported plays count; a missing song is the Library's too.
  assert.equal(read.get(imported)?.lastCountedAt, 20 * DAY);
  assert.equal(read.has(missing), true);
  // Played before today and no forgotten favorite: neither rule can pick it.
  assert.equal(read.has(remembered), false);
});

test("Made for you reads the full rows of only the songs it picked, as the song list has them", async () => {
  const db = await openTestDatabase();
  const one = addTrack(db, { title: "One", artist: "Someone" });
  const two = addTrack(db, { title: "Two", artist: "Someone" });
  addTrack(db, { title: "Three", artist: "Someone" });
  const rows = madeForYouRows(db, [two, one]);
  assert.deepEqual(rows.map((row) => row.id).sort(), [one, two].sort());
  assert.deepEqual(
    rows.find((row) => row.id === two),
    listSongs(db).find((song) => song.id === two),
  );
  assert.deepEqual(madeForYouRows(db, []), []);
});

test("Throwbacks reads the counted plays inside its weeks only, as plays of each song's Library file", async () => {
  const db = await openTestDatabase();
  const song = (title: string) => addTrack(db, { title, artist: "Someone", addedAt: 7 });
  const kept = song("Kept");
  const streamed = song("Streamed");
  const imported = song("Imported");
  const outside = song("Outside");
  const uncounted = song("Uncounted");
  linkFileSongs(db, [kept, streamed, imported, outside, uncounted]);
  play(db, kept, 10 * DAY);
  play(db, kept, 10 * DAY + 1000);
  play(db, imported, 30 * DAY, { imported: true });
  play(db, outside, 20 * DAY);
  play(db, uncounted, 10 * DAY, { counted: false });
  // A stream of a Library song is that song's play.
  db.run(sql`INSERT INTO play_events (video_id, started_at, listened_ms, duration_ms, end_reason,
      counted, source, song_id)
    VALUES ('v1', ${11 * DAY}, 180000, 180000, 'completed', 1, 'phone',
      (SELECT song_id FROM song_files WHERE track_id = ${streamed}))`);

  const read = throwbackPlays(db, [
    { start: 10 * DAY, end: 12 * DAY },
    { start: 30 * DAY, end: 31 * DAY },
  ]);
  assert.deepEqual(
    read.map((row) => [row.id, row.at, row.imported]).sort((a, b) => Number(a[1]) - Number(b[1])),
    [
      [kept, 10 * DAY, false],
      [kept, 10 * DAY + 1000, false],
      [streamed, 11 * DAY, false],
      [imported, 30 * DAY, true],
    ],
  );
  assert.equal(read[0]?.addedAt, 7);
  assert.deepEqual(throwbackPlays(db, []), []);
  assert.equal(oldestCountedPlayAt(db), 10 * DAY);
});

test("no counted play: no oldest play", async () => {
  const db = await openTestDatabase();
  const one = addTrack(db, { title: "One", artist: "Someone" });
  linkFileSongs(db, [one]);
  play(db, one, 5 * DAY, { counted: false });
  assert.equal(oldestCountedPlayAt(db), null);
});
