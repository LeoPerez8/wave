/// <reference types="node" />
import { statsWindow, type PlayEvent, type YtAlbumSong } from "@wave/core";
import { sql } from "drizzle-orm";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { saveImportedPlays } from "./blackPlayer.ts";
import { endPlay, recordPlay } from "./playHistory.ts";
import { removePlays } from "./playRemovals.ts";
import { songPlayTotals } from "./stats.ts";
import { playedReleases } from "./statsTaste.ts";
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
