import assert from "node:assert/strict";
import { test } from "node:test";

import { smartPlayWindows, type PlayEvent, type YtAlbumSong } from "@wave/core";
import { sql } from "drizzle-orm";

import { listSongs } from "./libraryQueries.ts";
import {
  albumsSongs,
  madeForYouListening,
  madeForYouRows,
  oldestCountedPlayAt,
  smartPlaylistSongs,
  songsAddedSince,
  throwbackPlays,
} from "./madeForYou.ts";
import { homePlays, recordPlay } from "./playHistory.ts";
import { linkFileSongs } from "./songs.ts";
import { importStream } from "./streamedCounter.ts";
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
    db.get<{ key: string | null }>(sql`SELECT recording_key AS "key" FROM tracks WHERE id = ${id}`)!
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

test("a playlist with the owner's rules reads every Library song's light row, its length too", async () => {
  const db = await openTestDatabase();
  const remembered = addTrack(db, { title: "Remembered", artist: "Someone", addedAt: 9 });
  const firstToday = addTrack(db, { title: "First today", artist: "Someone", addedAt: 8 });
  const missing = addMissingSong(db, { title: "Missing", artist: "Someone" });
  linkFileSongs(db, [remembered, firstToday, missing]);
  star(db, remembered, 10 * DAY);
  play(db, remembered, TODAY - 3 * DAY);
  play(db, firstToday, TODAY + 1000);
  const read = new Map(smartPlaylistSongs(db, TODAY).map((row) => [row.id, row]));
  const length = (id: number) =>
    db.get<{ ms: number }>(sql`SELECT duration_ms AS "ms" FROM tracks WHERE id = ${id}`)!.ms;
  // Played before today and no forgotten favorite: the owner's rules may still pick it.
  assert.deepEqual(read.get(remembered), {
    id: remembered,
    addedAt: 9,
    recordingKey: db.get<{ key: string | null }>(
      sql`SELECT recording_key AS "key" FROM tracks WHERE id = ${remembered}`,
    )!.key,
    lastCountedAt: TODAY - 3 * DAY,
    countedBeforeToday: true,
    starredAt: 10 * DAY,
    durationMs: length(remembered),
    genreKey: null,
    albumKey: read.get(remembered)?.albumKey,
    artistKeys: ["someone"],
    released: null,
    file: { lossless: false, bitrateKbps: null },
    playCounts: { allTime: 1, days30: 1, days90: 1, thisYear: 1 },
  });
  assert.deepEqual(
    [read.get(firstToday)?.lastCountedAt, read.get(firstToday)?.countedBeforeToday],
    [TODAY + 1000, false],
  );
  assert.equal(read.has(missing), true);
  assert.equal(read.size, 3);
});

test("the owner's rules' light row has each song's date, file and counted plays by window", async () => {
  const db = await openTestDatabase();
  const dated = addTrack(db, { title: "Dated", artist: "Someone", album: "Record", year: 1987 });
  const lossless = addTrack(db, { title: "Lossless", artist: "Someone", durationMs: 0 });
  const missing = addMissingSong(db, { title: "Missing", artist: "Someone" });
  linkFileSongs(db, [dated, lossless, missing]);
  db.run(sql`UPDATE tracks SET release_date = '1985-06', bitrate_kbps = 320 WHERE id = ${dated}`);
  db.run(sql`UPDATE tracks SET file_name = 'Lossless.FLAC', bitrate_kbps = NULL
    WHERE id = ${lossless}`);
  const windows = smartPlayWindows(TODAY);
  // Each window takes a play from its first midnight on, not one a moment before.
  play(db, dated, windows.days30);
  play(db, dated, windows.days30 - 1);
  play(db, dated, windows.days90 - 1);
  play(db, dated, windows.thisYear - 1, { imported: true });
  play(db, dated, TODAY + 1000);
  // Neither an uncounted play nor a removed one counts, as in Stats.
  play(db, dated, TODAY + 2000, { counted: false });
  play(db, dated, TODAY + 3000);
  db.run(sql`UPDATE play_events SET removed = 1 WHERE started_at = ${TODAY + 3000}`);
  play(db, lossless, windows.days90);

  const read = new Map(smartPlaylistSongs(db, TODAY).map((row) => [row.id, row]));
  assert.deepEqual(
    [read.get(dated)?.released, read.get(dated)?.file, read.get(dated)?.playCounts],
    [
      "1985-06",
      { lossless: false, bitrateKbps: 320 },
      {
        allTime: 5,
        days30: 2,
        // 5 February 1971: 1 January is after 90 days back and before 30 days back, so the
        // imported play of 31 December counts for 90 days but not this year.
        days90: 4,
        thisYear: 3,
      },
    ],
  );
  assert.deepEqual(
    [read.get(lossless)?.released, read.get(lossless)?.file, read.get(lossless)?.durationMs],
    [null, { lossless: true, bitrateKbps: null }, 0],
  );
  assert.deepEqual(read.get(lossless)?.playCounts, {
    allTime: 1,
    days30: 0,
    days90: 1,
    thisYear: 0,
  });
  // A missing song has no file here, and no play.
  assert.deepEqual(
    [read.get(missing)?.file, read.get(missing)?.playCounts],
    [null, { allTime: 0, days30: 0, days90: 0, thisYear: 0 }],
  );
  // The year stands in when the song has no date of its own.
  db.run(sql`UPDATE tracks SET release_date = NULL WHERE id = ${dated}`);
  assert.equal(smartPlaylistSongs(db, TODAY).find((row) => row.id === dated)?.released, "1987");
  // With names, for the dates the owner typed (Core's `smartSongsWithTypedDates`).
  const named = smartPlaylistSongs(db, TODAY, true).find((row) => row.id === dated);
  assert.deepEqual([named?.title, named?.artist, named?.album], ["Dated", "Someone", "Record"]);
});

test("the owner's rules read each song's counted plays as Stats counts them, for Most and Least played", async () => {
  const db = await openTestDatabase();
  const song = (title: string) => addTrack(db, { title, artist: "Someone", addedAt: 7 });
  const often = song("Often");
  const once = song("Once");
  const never = song("Never");
  linkFileSongs(db, [often, once, never]);
  play(db, often, TODAY - 9 * DAY);
  play(db, often, TODAY - 5 * DAY, { imported: true });
  play(db, often, TODAY - 2 * DAY);
  play(db, often, TODAY - DAY, { counted: false });
  play(db, once, TODAY + 1000);
  play(db, never, TODAY - DAY, { counted: false });
  const read = new Map(
    smartPlaylistSongs(db, TODAY).map((row) => [row.id, row.playCounts?.allTime]),
  );
  assert.deepEqual([read.get(often), read.get(once), read.get(never)], [3, 1, 0]);
  // The same totals as Home's Most played, which Stats counts.
  const shown = new Map(
    homePlays(db).mostPlayed.flatMap((row) =>
      row.source === "library" ? [[row.track.id, row.playCount] as const] : [],
    ),
  );
  assert.deepEqual([shown.get(often), shown.get(once), shown.get(never)], [3, 1, undefined]);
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
    read
      .map((row) => ["id" in row ? row.id : null, row.at, row.imported])
      .sort((a, b) => Number(a[1]) - Number(b[1])),
    [
      [kept, 10 * DAY, false],
      [kept, 10 * DAY + 1000, false],
      [streamed, 11 * DAY, false],
      [imported, 30 * DAY, true],
    ],
  );
  assert.equal(read[0] !== undefined && "addedAt" in read[0] ? read[0].addedAt : null, 7);
  assert.deepEqual(throwbackPlays(db, []), []);
  assert.equal(oldestCountedPlayAt(db), 10 * DAY);
});

const ytSong = (videoId: string, title: string): YtAlbumSong => ({
  videoId,
  title,
  artists: ["Someone"],
  album: null,
  albumId: null,
  durationMs: 180_000,
  artworkUrl: null,
  explicit: false,
});

/** A counted stream of [song] that Wave recorded at [startedAt]. */
const stream = (db: TestDatabase, song: YtAlbumSong, startedAt: number) => {
  const event: PlayEvent = {
    trackId: `yt:${song.videoId}`,
    context: null,
    startedAt,
    listenedMs: 180_000,
    durationMs: 180_000,
    endReason: "completed",
    counted: true,
    source: "phone",
  };
  recordPlay(db, event, false, song);
};

test("Throwbacks reads a song only streamed as Stats counts it: a play of its YT Music song", async () => {
  const db = await openTestDatabase();
  const only = ytSong("only-streamed", "Only streamed");
  stream(db, only, 10 * DAY);
  stream(db, only, 11 * DAY);
  const read = throwbackPlays(db, [{ start: 10 * DAY, end: 12 * DAY }]);
  assert.deepEqual(
    read
      .map((row) => ("stream" in row ? [row.stream.videoId, row.stream.title, row.at] : null))
      .toSorted((a, b) => Number(a?.[2]) - Number(b?.[2])),
    [
      ["only-streamed", "Only streamed", 10 * DAY],
      ["only-streamed", "Only streamed", 11 * DAY],
    ],
  );
  assert.equal(read[0]?.imported, false);
});

test("Throwbacks leaves out the plays recovered from the old stream counter: their dates are spread guesses", async () => {
  const db = await openTestDatabase();
  importStream(db, ytSong("recovered", "Recovered"), 10 * DAY);
  const kept = addTrack(db, { title: "Kept", artist: "Someone" });
  linkFileSongs(db, [kept]);
  play(db, kept, 10 * DAY, { imported: true });
  const read = throwbackPlays(db, [{ start: 10 * DAY, end: 12 * DAY }]);
  // Only BlackPlayer's import is an imported play Throwbacks counts (in its year steps).
  assert.deepEqual(
    read.map((row) => ["id" in row ? row.id : null, row.imported]),
    [[kept, true]],
  );
});

test("no counted play: no oldest play", async () => {
  const db = await openTestDatabase();
  const one = addTrack(db, { title: "One", artist: "Someone" });
  linkFileSongs(db, [one]);
  play(db, one, 5 * DAY, { counted: false });
  assert.equal(oldestCountedPlayAt(db), null);
});
