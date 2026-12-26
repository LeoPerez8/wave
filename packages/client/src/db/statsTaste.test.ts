/// <reference types="node" />
import {
  genrePlayShares,
  statsDevices,
  statsGenreMonths,
  statsWindow,
  type PlayEvent,
  type YtAlbumSong,
} from "@wave/core";
import { sql } from "drizzle-orm";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { saveImportedPlays } from "./blackPlayer.ts";
import { endPlay, recordPlay } from "./playHistory.ts";
import { removePlays } from "./playRemovals.ts";
import { linkSongs } from "./songs.ts";
import { songGenres, songPlayTotals } from "./stats.ts";
import {
  genreMonthsHistory,
  neverPlayedSongs,
  playedReleases,
  statsTasteHistory,
} from "./statsTaste.ts";
import { addTrack, openTestDatabase, type TestDatabase } from "./testDatabase.ts";

const NOW = new Date(2026, 11, 25, 20).getTime();
const DAY = 24 * 60 * 60 * 1000;
const ALL = statsWindow("all", NOW);

let db: TestDatabase;
beforeEach(async () => {
  db = await openTestDatabase();
});

/** A whole play [days] ago of a Library song, or of a stream; its row id. */
const played = (song: number | YtAlbumSong, days: number, over: Partial<PlayEvent> = {}) => {
  const event: PlayEvent = {
    trackId: typeof song === "number" ? String(song) : `yt:${song.videoId}`,
    context: null,
    startedAt: NOW - days * DAY,
    listenedMs: 180_000,
    durationMs: 180_000,
    endReason: "completed",
    counted: true,
    source: "phone",
    ...over,
  };
  const id = recordPlay(db, event, false, typeof song === "number" ? undefined : song);
  endPlay(db, id, event);
  return id;
};
const stream = (over: Partial<YtAlbumSong> = {}): YtAlbumSong => ({
  videoId: "v-airbag",
  title: "Airbag",
  artists: ["Radiohead"],
  album: "OK Computer",
  albumId: null,
  durationMs: 284_000,
  artworkUrl: null,
  explicit: false,
  ...over,
});
const plays = (rows: readonly { readonly countedPlays: number }[]) =>
  rows.map(({ countedPlays }) => countedPlays);

test("each song heard has its counted plays and what dates it, its file's first", () => {
  const airbag = addTrack(db, {
    title: "Airbag",
    artist: "Radiohead",
    album: "OK Computer",
    year: 2017,
    durationMs: 284_000,
  });
  db.run(sql`UPDATE tracks SET release_date = '1997-05-21' WHERE id = ${airbag}`);
  addTrack(db, { title: "Never heard" });
  played(airbag, 3);
  played(stream(), 2);
  played(airbag, 1, { counted: false, listenedMs: 4_000, endReason: "skipped" });

  assert.deepEqual(
    playedReleases(db, ALL).map(({ title, artist, album, inLibrary, original, year }) => ({
      title,
      artist,
      album,
      inLibrary,
      original,
      year,
    })),
    [
      {
        title: "Airbag",
        artist: "Radiohead",
        album: "OK Computer",
        inLibrary: true,
        original: "1997-05-21",
        year: 2017,
      },
    ],
  );
  // The file's plays and its stream's are one song's, as the ranking counts them.
  assert.deepEqual(plays(playedReleases(db, ALL)), [2]);
  assert.deepEqual(plays(songPlayTotals(db, ALL)), [2]);
});

test("a song with no file has the names it keeps, and no year of its own", () => {
  played(stream(), 2);
  const [song] = playedReleases(db, ALL);
  assert.deepEqual(
    [song?.title, song?.artist, song?.album, song?.inLibrary, song?.original, song?.year],
    ["Airbag", "Radiohead", "OK Computer", false, null, null],
  );
});

test("imported plays count and removed ones don't", () => {
  const song = addTrack(db, { title: "Time", year: 1973 });
  const other = addTrack(db, { title: "Money", year: 1973 });
  saveImportedPlays(db, [{ trackId: song, startedAt: NOW - 400 * DAY }]);
  played(song, 2);
  const removed = played(song, 1);
  const alone = played(other, 1);
  removePlays(db, [removed, alone], NOW);
  assert.deepEqual(plays(playedReleases(db, ALL)), [2]);
});

const DECEMBER = 11;
const NOVEMBER = 10;

test("genres by month weigh Wave's own plays as the podium does, imports left out", () => {
  const rock = addTrack(db, { title: "Rock", genre: "Rock" });
  const pop = addTrack(db, { title: "Pop", genre: "Pop" });
  for (let i = 0; i < 6; i++) played(rock, 1 + i);
  for (let i = 0; i < 4; i++) played(pop, 30 + i);
  removePlays(db, [played(pop, 2)], NOW);
  played(pop, 3, { counted: false, listenedMs: 4_000, endReason: "skipped" });
  played(pop, 400);

  const read = () => genreMonthsHistory(db, NOW, true);
  const { months, genres, spans } = read();
  assert.deepEqual(
    months.map(({ month, id, countedPlays }) => [month, id, countedPlays]).toSorted(),
    [
      [NOVEMBER, pop, 4],
      [DECEMBER, rock, 6],
    ].toSorted(),
  );
  const shown = statsGenreMonths(months, genres, spans, "en");
  const year = songPlayTotals(db, statsWindow("year", NOW)).map(({ song, ...totals }) => ({
    ...totals,
    id: song.kind === "library" ? song.id : song.videoId,
  }));
  assert.deepEqual(shown?.families, genrePlayShares(year, songGenres(db, [rock, pop])));

  saveImportedPlays(db, [{ trackId: pop, startedAt: NOW - 10 * DAY }]);
  assert.deepEqual(read().months, months);
});

test("the Library heard counts a song's copy, stream and imported plays, not removed ones", () => {
  addTrack(db, {
    title: "Airbag",
    artist: "Radiohead",
    album: "OK Computer",
    durationMs: 284_000,
  });
  const imported = addTrack(db, { title: "Imported" });
  const skipped = addTrack(db, { title: "Skipped" });
  const removed = addTrack(db, { title: "Removed" });
  const never = addTrack(db, { title: "Never" });
  const missing = addTrack(db, { title: "Missing" });
  db.run(sql`UPDATE tracks SET path = NULL WHERE id = ${missing}`);
  // As the store does once a scan has saved files.
  linkSongs(db);
  played(stream(), 2);
  saveImportedPlays(db, [{ trackId: imported, startedAt: NOW - 400 * DAY }]);
  played(skipped, 3, { counted: false, listenedMs: 4_000, endReason: "skipped" });
  removePlays(db, [played(removed, 4)], NOW);

  const { library } = statsTasteHistory(db, NOW);
  assert.deepEqual(library, { songs: 5, heard: 2 });
  assert.deepEqual(neverPlayedSongs(db), [never, removed, skipped]);
});

test("each device has its own plays, imports the phone's, removed ones none's", () => {
  const song = addTrack(db, { title: "Song" });
  const other = addTrack(db, { title: "Other" });
  played(song, 1);
  played(other, 2, { source: "auto" });
  played(song, 3, { source: "auto" });
  played(song, 4, { source: "auto" });
  saveImportedPlays(db, [{ trackId: other, startedAt: NOW - 400 * DAY }]);
  removePlays(db, [played(song, 5, { source: "desktop" })], NOW);

  const devices = statsDevices(statsTasteHistory(db, NOW).devices);
  assert.deepEqual(
    devices.map(({ device, songs }) => [device, plays(songs)]),
    [
      ["phone", [1, 1]],
      ["auto", [2, 1]],
    ],
  );
});

test("a new Library has nothing heard and no plays", () => {
  const { months, genres } = genreMonthsHistory(db, NOW, true);
  const { library, devices } = statsTasteHistory(db, NOW);
  assert.deepEqual(
    { months, genres, library, devices },
    { months: [], genres: [], library: { songs: 0, heard: 0 }, devices: [] },
  );
});
