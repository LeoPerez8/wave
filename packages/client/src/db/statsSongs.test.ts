/// <reference types="node" />
import type { PlayEvent, YtAlbumSong } from "@wave/core";
import * as Effect from "effect/Effect";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { saveImportedPlays } from "./blackPlayer.ts";
import { endPlay, recordPlay } from "./playHistory.ts";
import { removePlays } from "./playRemovals.ts";
import { shownSongs } from "./songs.ts";
import { songPlayTotals } from "./stats.ts";
import { statsDatabaseReads } from "./statsQueries.ts";
import { statsSongPlays, statsSongsPage } from "./statsSongs.ts";
import { addTrack, openTestDatabase, type TestDatabase } from "./testDatabase.ts";

const NOW = new Date(2026, 11, 25, 20).getTime();
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

let db: TestDatabase;
beforeEach(async () => {
  db = await openTestDatabase();
});

const play = (
  trackId: number | string,
  startedAt: number,
  overrides: Partial<PlayEvent> = {},
): PlayEvent => ({
  trackId: String(trackId),
  context: null,
  startedAt,
  listenedMs: 180_000,
  durationMs: 180_000,
  endReason: "completed",
  counted: true,
  source: "phone",
  ...overrides,
});
/** Records [event] and ends it, as the player does; answers its row id. */
const played = (event: PlayEvent, streamed?: YtAlbumSong): number => {
  const id = recordPlay(db, event, false, streamed);
  endPlay(db, id, event);
  return id;
};
/** A skip in the first seconds: no counted play. */
const early = { endReason: "skipped", listenedMs: 5_000, counted: false } as const;

/** Each list as its kind and, by song, the title and the reason. */
const page = () => {
  const reads = {
    ...statsDatabaseReads(db),
    statsSongPlays: (window: Parameters<typeof statsSongPlays>[1]) =>
      Effect.sync(() => statsSongPlays(db, window)),
    shownSongs: (ids: readonly number[]) => Effect.sync(() => shownSongs(db, ids)),
  };
  return Effect.runSync(statsSongsPage(reads, () => NOW)).map(({ kind, songs }) => [
    kind,
    songs.map(({ item, reason }) => ({
      title: item.source === "library" ? item.track.title : item.song.title,
      source: item.source,
      reason,
    })),
  ]);
};

test("the skip rate reads uncounted plays, and an interrupted or ongoing one counts for neither", () => {
  const id = addTrack(db, { title: "So What" });
  for (let at = 0; at < 4; at++) played(play(id, NOW - DAY * (at + 2), early));
  played(play(id, NOW - DAY * 8, { endReason: "skipped", listenedMs: 60_000 }));
  played(play(id, NOW - DAY * 9));
  played(play(id, NOW - DAY * 10, { endReason: "stopped" }));
  played(play(id, NOW - DAY * 11, { endReason: "interrupted" }));
  recordPlay(db, play(id, NOW - HOUR, { endReason: "stopped" }));

  assert.deepEqual(page(), [
    [
      "skipped",
      [{ title: "So What", source: "library", reason: { kind: "skipped", times: 5, of: 7 } }],
    ],
  ]);
});

test("a file and its stream are one song, counted as the ranking counts it", () => {
  const id = addTrack(db, {
    title: "Airbag",
    artist: "Radiohead",
    album: "OK Computer",
    durationMs: 284_000,
  });
  const airbag: YtAlbumSong = {
    videoId: "v-airbag",
    title: "Airbag",
    artists: ["Radiohead"],
    album: "OK Computer",
    durationMs: 284_000,
    artworkUrl: null,
    explicit: false,
    albumId: null,
  };
  const evening = new Date(2026, 10, 3, 18).getTime();
  for (let at = 0; at < 3; at++) played(play(id, evening + at * HOUR));
  for (let at = 0; at < 3; at++) played(play("yt:v-airbag", evening + (at + 0.5) * HOUR), airbag);

  const plays = statsSongPlays(db, { from: 0, to: NOW });
  assert.equal(plays.length, 1);
  assert.equal(
    plays[0]!.countedAt.length,
    songPlayTotals(db, { from: 0, to: NOW })[0]!.countedPlays,
  );
  const [[kind, songs] = []] = page();
  assert.equal(kind, "repeat");
  assert.deepEqual(songs, [
    {
      title: "Airbag",
      source: "library",
      reason: { kind: "repeat", plays: 6, day: evening },
    },
  ]);
});

test("a song with no file shows as its stream", () => {
  const song: YtAlbumSong = {
    videoId: "v-low",
    title: "Low Tide",
    artists: ["Coast Radio"],
    album: null,
    durationMs: 180_000,
    artworkUrl: null,
    explicit: false,
    albumId: null,
  };
  for (let at = 0; at < 5; at++) played(play("yt:v-low", NOW - DAY * (at + 1), early), song);
  assert.deepEqual(page(), [
    [
      "skipped",
      [{ title: "Low Tide", source: "stream", reason: { kind: "skipped", times: 5, of: 5 } }],
    ],
  ]);
});

test("removed plays, imported ones and those from before the 12 months are left out", () => {
  const id = addTrack(db, { title: "So What" });
  const day = NOW - 10 * DAY;
  const [first] = Array.from({ length: 5 }, (_, at) => played(play(id, day + at * 1000)));
  assert.equal(page().length, 1);
  removePlays(db, [first!], NOW);
  assert.deepEqual(page(), []);

  saveImportedPlays(
    db,
    Array.from({ length: 5 }, (_, at) => ({ trackId: id, startedAt: day + at * 1000 })),
  );
  for (let at = 0; at < 9; at++) played(play(id, NOW - 400 * DAY + at * 1000, early));
  assert.deepEqual(page(), []);
});
