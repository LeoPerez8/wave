/// <reference types="node" />
import {
  statsWindow,
  type PlayEvent,
  type StatsPeriod,
  type StatsWindow,
  type TrackRef,
  type YtAlbumSong,
} from "@wave/core";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import { creditSplits, relinkCredits } from "./credits.ts";
import { keptTotalsSettled, settleKeptTotals } from "./keptPlayTotals.ts";
import { recordPlay } from "./playHistory.ts";
import { removePlays } from "./playRemovals.ts";
import { rankedSongArtists } from "./statsGenreArtists.ts";
import { statsGenrePage } from "./statsGenreQuery.ts";
import { statsDatabaseReads, statsQueries } from "./statsQueries.ts";
import { keepStreamedGenre } from "./streamedGenres.ts";
import { addTrack, openTestDatabase, type TestDatabase } from "./testDatabase.ts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 25, 15);
const PERIODS: readonly StatsPeriod[] = ["week", "month", "year", "all"];

const streamed = (videoId: string, artist: string): YtAlbumSong => ({
  videoId,
  title: `Song ${videoId}`,
  artists: [artist],
  album: null,
  albumId: null,
  artworkUrl: "https://cover",
  durationMs: 180_000,
  explicit: false,
});
const echoes = streamed("v-echoes", "Night Ferry");
const drift = streamed("v-drift", "Glass Garden");

const play = (trackId: string, daysAgo: number, counted = true): PlayEvent => ({
  trackId,
  context: null,
  startedAt: NOW - daysAgo * DAY - 1_000,
  listenedMs: counted ? 180_000 : 5_000,
  durationMs: 180_000,
  endReason: counted ? "completed" : "skipped",
  counted,
  source: "phone",
});

let db: TestDatabase;
let rock: number;
let both: number;

/** The genre page and the podium's bars, read as the app reads them. */
const read = (key: string, period: StatsPeriod, streams = true) => {
  const store = {
    ...statsDatabaseReads(db),
    rankedSongArtists: (window: StatsWindow, songs: readonly TrackRef[]) =>
      Effect.sync(() => rankedSongArtists(db, window, songs)),
  };
  const includeStreamed = Effect.succeed(streams);
  return {
    page: Effect.runSync(statsGenrePage(store, includeStreamed, key, period, () => NOW)),
    bars: Effect.runSync(statsQueries(store, includeStreamed, () => NOW).topGenres(period)),
  };
};

const songsOf = (page: ReturnType<typeof read>["page"]) =>
  page?.songs.map(({ item, countedPlays }) => [
    item.source === "library" ? item.track.title : item.song.title,
    countedPlays,
  ]);
const artistsOf = (page: ReturnType<typeof read>["page"]) =>
  page?.artists.map(({ item, countedPlays }) => [item.name, "online" in item, countedPlays]);

const settle = () => {
  for (let step = 0; step < 1_000; step++) if (settleKeptTotals(db)) return;
  throw new Error("kept totals never settled");
};

beforeEach(async () => {
  db = await openTestDatabase();
  rock = addTrack(db, { title: "Stone", artist: "A feat. B", album: "One", genre: "Rock" });
  both = addTrack(db, { title: "Blend", artist: "A", album: "One", genre: "Rock; Jazz" });
  const pop = addTrack(db, { title: "Bubble", artist: "A", album: "Two", genre: "Pop" });
  relinkCredits(db, creditSplits());
  recordPlay(db, play(String(rock), 1));
  recordPlay(db, play(String(rock), 2));
  recordPlay(db, play(String(rock), 3, false));
  recordPlay(db, play(String(rock), 60));
  recordPlay(db, play(String(both), 4));
  recordPlay(db, play(String(pop), 1));
  for (const daysAgo of [1, 2, 3]) recordPlay(db, play("yt:v-echoes", daysAgo), false, echoes);
  recordPlay(db, play("yt:v-drift", 2), false, drift);
  keepStreamedGenre(db, "v-echoes", "Rock");
  keepStreamedGenre(db, "v-drift", null);
});

for (const kept of [false, true])
  describe(kept ? "with the kept totals settled" : "while the kept totals settle", () => {
    beforeEach(() => {
      if (kept) settle();
      else db.run(sql`UPDATE played_songs SET state = 1`);
      assert.equal(keptTotalsSettled(db), kept);
    });

    test("a genre's songs and their artists over the period, streamed ones included", () => {
      const { page } = read("rock", "month");
      assert.deepEqual(songsOf(page), [
        ["Song v-echoes", 3],
        ["Stone", 2],
        ["Blend", 1],
      ]);
      // A's Pop song isn't here, and a collaboration counts for each artist.
      assert.deepEqual(artistsOf(page), [
        ["A", false, 3],
        ["Night Ferry", true, 3],
        ["B", false, 2],
      ]);
    });

    test("its share is the bar's in every period", () => {
      for (const period of PERIODS)
        for (const bar of read("rock", period).bars)
          assert.equal(read(bar.family.key, period).page?.share, bar.share, period);
      assert.deepEqual(songsOf(read("rock", "all").page)?.slice(0, 2), [
        ["Song v-echoes", 3],
        ["Stone", 3],
      ]);
    });
  });

test("a removed play leaves the songs, the artists and the share", () => {
  const ids = db.all<{ id: number }>(sql`SELECT id FROM play_events WHERE video_id = 'v-echoes'`);
  removePlays(
    db,
    ids.map((row) => row.id),
    NOW,
  );
  const { page, bars } = read("rock", "month");
  assert.deepEqual(songsOf(page), [
    ["Stone", 2],
    ["Blend", 1],
  ]);
  assert.deepEqual(artistsOf(page), [
    ["A", false, 3],
    ["B", false, 2],
  ]);
  assert.equal(page?.share, bars.find((bar) => bar.family.key === "rock")?.share);
});

test("a stream downloaded later is one song, its genre and artists the file's", () => {
  const file = addTrack(db, { title: "Echoes", artist: "C", album: "Three", genre: "Rock" });
  relinkCredits(db, creditSplits());
  db.run(sql`UPDATE tracks SET video_id = 'v-echoes' WHERE id = ${file}`);
  recordPlay(db, play(String(file), 1));
  const { page } = read("rock", "month");
  assert.deepEqual(songsOf(page)?.[0], ["Echoes", 4]);
  assert.deepEqual(artistsOf(page)?.[0], ["C", false, 4]);
});

test("with Fix songs online off, streamed songs leave the page as they leave the bar", () => {
  const { page, bars } = read("rock", "month", false);
  assert.deepEqual(songsOf(page), [
    ["Stone", 2],
    ["Blend", 1],
  ]);
  assert.equal(page?.share, bars.find((bar) => bar.family.key === "rock")?.share);
});

test("a genre with no play in the period has no page", () => {
  assert.equal(read("metal", "all").page, null);
});

test("every period's artists are Stats' own when every song is asked for", () => {
  settle();
  for (const period of PERIODS) {
    const window = statsWindow(period, NOW);
    const reads = statsDatabaseReads(db);
    const refs = Effect.runSync(reads.songPlayTotals(window)).map(({ song }) => song);
    assert.deepEqual(
      rankedSongArtists(db, window, refs),
      Effect.runSync(reads.playedEntityTotals(window)).artists,
      period,
    );
  }
});
