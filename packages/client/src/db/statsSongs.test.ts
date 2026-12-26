/// <reference types="node" />
import type { PlayEvent, YtAlbumSong } from "@wave/core";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { saveImportedPlays } from "./blackPlayer.ts";
import { endPlay, recordPlay } from "./playHistory.ts";
import { removePlays } from "./playRemovals.ts";
import { shownSongs } from "./songs.ts";
import { songPlayTotals } from "./stats.ts";
import { statsDatabaseReads } from "./statsQueries.ts";
import { endedSql, statsSongPlays, statsSongsPage } from "./statsSongs.ts";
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

test("a song started again wasn't skipped, and that play leaves the rate", () => {
  const id = addTrack(db, { title: "So What" });
  const other = addTrack(db, { title: "Blue in Green" });
  const skipped = { endReason: "skipped" } as const;
  const minute = 60_000;
  // Heard almost to its end and started again with Previous, ten nights; five of them, then skipped.
  for (let at = 1; at <= 10; at++) {
    const start = NOW - DAY * at;
    played(play(id, start, { ...skipped, listenedMs: 170_000 }));
    played(play(id, start + 171_000, at <= 5 ? { ...skipped, listenedMs: 60_000 } : {}));
    played(play(other, start + 6 * minute, { listenedMs: minute, endReason: "stopped" }));
  }
  const rate = () => {
    const { ended, skipped: skips, finished } = statsSongPlays(db, { from: 0, to: NOW })[0]!;
    return [ended, skips, finished];
  };
  assert.deepEqual(rate(), [10, 5, 5]);

  // Skipped to another song and come back to, or played again the next day: a skip.
  const back = NOW - DAY * 20;
  played(play(id, back, { ...skipped, listenedMs: 10_000 }));
  played(play(other, back + 11_000, { ...skipped, listenedMs: 4_000, counted: false }));
  played(play(id, back + 16_000));
  const later = NOW - DAY * 26;
  played(play(id, later, { ...skipped, listenedMs: 10_000 }));
  played(play(id, later + DAY));
  assert.deepEqual(rate(), [14, 7, 7]);

  // An import's made-up date is no play in between.
  const between = NOW - DAY * 22;
  played(play(id, between, { ...skipped, listenedMs: 10_000 }));
  played(play(id, between + 11_000));
  saveImportedPlays(db, [{ trackId: other, startedAt: between + 5_000 }]);
  assert.deepEqual(rate(), [15, 7, 8]);

  // Paused for hours, then started again: the pause isn't in the time listened.
  const paused = NOW - DAY * 23;
  played(play(id, paused, { ...skipped, listenedMs: 10_000 }));
  played(play(id, paused + 5 * HOUR));
  assert.deepEqual(rate(), [16, 7, 9]);

  // The desktop app's plays come between none of the phone's, and are no restart of one.
  const both = NOW - DAY * 24;
  played(play(id, both, { ...skipped, listenedMs: 10_000 }));
  played(play(other, both + 5_000, { source: "desktop" }));
  played(play(id, both + 11_000, { source: "auto" }));
  assert.deepEqual(rate(), [17, 7, 10]);
  const apart = NOW - DAY * 25;
  played(play(id, apart, { ...skipped, listenedMs: 10_000 }));
  played(play(id, apart + 11_000, { source: "desktop" }));
  assert.deepEqual(rate(), [19, 8, 11]);
});

test("the play after a skipped one is found by its start", () => {
  const plan = db
    .all<{ detail: string }>(sql`EXPLAIN QUERY PLAN SELECT ${endedSql} FROM play_events`)
    .map(({ detail }) => detail);
  assert.ok(
    plan.some((step) => /SEARCH following USING INDEX \w+ \(started_at>/u.test(step)),
    plan.join("\n"),
  );
  assert.ok(!plan.some((step) => step.includes("TEMP B-TREE")), plan.join("\n"));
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
