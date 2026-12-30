/// <reference types="node" />
import {
  availableRecaps,
  recap,
  recapWindow,
  type ArtistFirstPlay,
  type CountedListening,
  type PlayEvent,
  type RecapPeriod,
  type YtAlbumSong,
} from "@wave/core";
import { sql } from "drizzle-orm";
import assert from "node:assert/strict";
import { test } from "node:test";

import { creditSplits, relinkCredits } from "./credits.ts";
import type { LibraryDatabase } from "./database.ts";
import { keptArtistFirstPlays, settleKeptTotals } from "./keptPlayTotals.ts";
import { readConnections, replayRead, runReplayPassesWith } from "./offThreadReads.ts";
import { recordPlay } from "./playHistory.ts";
import { removePlays } from "./playRemovals.ts";
import {
  playedArtistFirstPlays,
  playedArtistTotals,
  recapPlays,
  summedArtistFirstPlays,
} from "./playedEntities.ts";
import { countedListeningPage } from "./stats.ts";
import {
  addTrack,
  asyncReadClient,
  openTestDatabase,
  traceQueries,
  type TestDatabase,
} from "./testDatabase.ts";

const MINUTE = 60_000;
const september: RecapPeriod = { kind: "month", year: 2026, month: 9 };
/** A local time in September 2026. */
const inSeptember = (day: number, hour = 20) => new Date(2026, 8, day, hour).getTime();

const airbag: YtAlbumSong = {
  videoId: "v-airbag",
  title: "Airbag",
  artists: ["Radiohead"],
  album: "OK Computer",
  durationMs: 6 * MINUTE,
  artworkUrl: "https://i.ytimg.com/airbag.jpg",
  explicit: false,
  albumId: "MPREb_ok",
};
const karma: YtAlbumSong = {
  ...airbag,
  videoId: "v-karma",
  title: "Karma Police",
  artists: ["Radiohead feat. Thom"],
};

const play = (trackId: string, startedAt: number, listenedMs = 6 * MINUTE): PlayEvent => ({
  trackId,
  context: null,
  startedAt,
  listenedMs,
  durationMs: 6 * MINUTE,
  endReason: "completed",
  counted: true,
  source: "phone",
});
const stream = (db: TestDatabase, song: YtAlbumSong, startedAt: number, listenedMs?: number) =>
  recordPlay(db, play(`yt:${song.videoId}`, startedAt, listenedMs), false, song);

/** The whole history's counted listening, read page by page as Recap availability reads it. */
const listening = (db: TestDatabase): CountedListening[] => {
  const rows: CountedListening[] = [];
  let after = 0;
  for (;;) {
    const page = countedListeningPage(db, after);
    rows.push(...page.rows);
    if (page.next === null) return rows;
    after = page.next;
  }
};

test("period pages seek by time, including equal timestamps across a page boundary", async () => {
  const db = await openTestDatabase();
  const window = recapWindow(september);
  stream(db, airbag, window.to + 1);
  stream(db, airbag, window.to);
  stream(db, airbag, window.from! - 1);
  for (let i = 0; i < 513; i++) stream(db, airbag, window.from!);
  const first = countedListeningPage(db, 0, window);
  assert.deepEqual(first.rows, [{ startedAt: window.from, listenedMs: 512 * 6 * MINUTE }]);
  assert.notEqual(first.next, null);
  const last = countedListeningPage(db, first.next!, window);
  assert.equal(last.next, null);
  assert.deepEqual(last.rows, [
    { startedAt: window.from, listenedMs: 6 * MINUTE },
    { startedAt: window.to + 1 - 15 * MINUTE, listenedMs: 6 * MINUTE },
  ]);
});

/** [period]'s Recap from the store, as Stats computes it. */
const recapOf = (db: TestDatabase, period: RecapPeriod) => {
  const plays = recapPlays(db, recapWindow(period));
  return recap({ period, listening: listening(db), ...plays });
};

test("a month of 4 hours of streaming alone has a Recap, with those songs and artists", async () => {
  const db = await openTestDatabase();
  // 40 plays of 6 minutes: 4 hours, all streamed.
  for (let i = 0; i < 30; i++) stream(db, airbag, inSeptember(1 + (i % 28)) + i);
  for (let i = 0; i < 10; i++) stream(db, karma, inSeptember(2 + i, 9));

  assert.deepEqual(availableRecaps(listening(db), new Date(2026, 9, 1).getTime()), [september]);
  const shown = recapOf(db, september);
  assert.equal(shown.minutesListened, 240);
  assert.deepEqual(
    shown.topSongs.map((entry) => [entry.id, entry.countedPlays]),
    [
      ["v-airbag", 30],
      ["v-karma", 10],
    ],
  );
  const plays = recapPlays(db, recapWindow(september));
  const name = (id: number | string) => plays.artists.find((artist) => artist.id === id)?.item.name;
  assert.deepEqual(
    shown.topArtists.map((entry) => [name(entry.id), entry.countedPlays]),
    [
      ["Radiohead", 40],
      ["Thom", 10],
    ],
  );
  assert.deepEqual(
    shown.discoveredArtists.map((entry) => name(entry.id)),
    ["Radiohead", "Thom"],
  );
  // YT Music doesn't say a streamed song's genre: no genre is made up for it.
  assert.deepEqual(shown.topGenres, []);
});

test("a streamed song a Library song now is counts as it, its genre and first play included", async () => {
  const db = await openTestDatabase();
  const id = addTrack(db, {
    title: "Airbag",
    artist: "Radiohead",
    album: "OK Computer",
    genre: "Rock",
  });
  relinkCredits(db, creditSplits());
  db.run(sql`UPDATE tracks SET video_id = 'v-airbag' WHERE id = ${id}`);
  // Streamed in August, before the download: Radiohead's first play.
  stream(db, airbag, new Date(2026, 7, 20).getTime());
  stream(db, airbag, inSeptember(3));
  recordPlay(db, play(String(id), inSeptember(4)));

  const shown = recapOf(db, september);
  assert.deepEqual(
    shown.topSongs.map((entry) => [entry.id, entry.countedPlays]),
    [[id, 2]],
  );
  assert.equal(shown.topArtists[0]?.countedPlays, 2);
  assert.deepEqual(shown.discoveredArtists, []);
  assert.deepEqual(
    shown.topGenres.map((entry) => entry.family.name),
    ["Rock"],
  );
});

test("Recap listening counts streamed plays beside the Library's, skips left out", async () => {
  const db = await openTestDatabase();
  const id = addTrack(db, { title: "Local" });
  recordPlay(db, play(String(id), inSeptember(1), 10 * MINUTE));
  stream(db, airbag, inSeptember(2), 20 * MINUTE);
  recordPlay(
    db,
    {
      ...play(`yt:${airbag.videoId}`, inSeptember(3), 5_000),
      counted: false,
      endReason: "skipped",
    },
    false,
    airbag,
  );
  assert.equal(recapOf(db, september).minutesListened, 30);
});

test("Recap and Stats period genres include cached streamed answers, respecting the switch", async () => {
  const { keepStreamedGenre } = await import("./streamedGenres.ts");
  const { songGenres } = await import("./stats.ts");
  const db = await openTestDatabase();
  stream(db, airbag, inSeptember(1));
  stream(db, airbag, inSeptember(2));
  stream(db, karma, inSeptember(3));
  keepStreamedGenre(db, airbag.videoId, "Rock");
  keepStreamedGenre(db, karma.videoId, null);
  const window = recapWindow(september);
  assert.deepEqual(
    recapOf(db, september).topGenres.map(({ family, share }) => [family.name, share]),
    [["Rock", 1]],
  );
  assert.deepEqual(
    recap({ period: september, listening: [], ...recapPlays(db, window, false) }).topGenres,
    [],
  );
  assert.deepEqual(songGenres(db, [airbag.videoId]), [{ id: airbag.videoId, genre: "Rock" }]);
  assert.deepEqual(songGenres(db, [airbag.videoId], false), []);
});

/** A pseudo-random sequence in [0, 1) (mulberry32), the same every run. */
const randomFrom = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
  return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
};

const settle = (db: TestDatabase) => {
  for (let step = 0; step < 1_000; step++) if (settleKeptTotals(db)) return;
  throw new Error("kept totals never settled");
};

const byArtist = (firsts: readonly ArtistFirstPlay[]) =>
  firsts.toSorted((a, b) => String(a.id).localeCompare(String(b.id)));

/** A history of Library songs, duets and streams at random times, some skipped or removed. */
const randomHistory = async (seed: number) => {
  const random = randomFrom(seed);
  const pick = <A>(from: readonly A[]): A => from[Math.floor(random() * from.length)]!;
  const db = await openTestDatabase();
  const artists = ["A", "B", "C", "D", "E", "F"];
  const files = Array.from({ length: 8 }, (_, index) =>
    addTrack(db, {
      title: `File ${index}`,
      artist: random() < 0.4 ? `${pick(artists)} & ${pick(artists)}` : pick(artists),
      album: `Album ${index % 3}`,
    }),
  );
  relinkCredits(db, creditSplits());
  const streams = Array.from({ length: 12 }, (_, index) => ({
    ...airbag,
    videoId: `v-${index}`,
    title: `Stream ${index}`,
    // Some of the Library's artists, some of nobody's in it.
    artists: random() < 0.4 ? [pick(artists), `Online ${index % 4}`] : [`Online ${index % 5}`],
    album: `Online album ${index % 3}`,
    albumId: `MPREb_${index % 3}`,
  }));
  const removable: number[] = [];
  for (let index = 0; index < 160; index++) {
    const at = inSeptember(1) - Math.floor(random() * 400 * 86_400_000);
    const counted = random() < 0.8;
    const song = random() < 0.5 ? null : pick(streams);
    const event = {
      ...play(song === null ? String(pick(files)) : `yt:${song.videoId}`, at),
      counted,
      endReason: counted ? ("completed" as const) : ("skipped" as const),
    };
    const id = recordPlay(db, event, false, song ?? undefined);
    if (random() < 0.15) removable.push(id);
  }
  removePlays(db, removable, inSeptember(2));
  return { db, files };
};

test("the kept credits give each artist the first play the history does, merged ones included", async () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const { db, files } = await randomHistory(seed);
    const everyone = () =>
      playedArtistTotals(db, { from: null, to: inSeptember(28) }).map(({ id }) => id);
    const same = (label: string) => {
      settle(db);
      const ids = [...everyone(), 987_654, "artist:nobody"];
      const kept = keptArtistFirstPlays(db, ids);
      assert.notEqual(kept, null, label);
      assert.ok(kept!.length > 0, label);
      assert.deepEqual(byArtist(kept!), byArtist(summedArtistFirstPlays(db, ids)), label);
      assert.deepEqual(byArtist(playedArtistFirstPlays(db, ids)), byArtist(kept!), label);
      const some = ids.slice(0, 2);
      assert.deepEqual(
        byArtist(keptArtistFirstPlays(db, some)!),
        byArtist(summedArtistFirstPlays(db, some)),
        label,
      );
    };
    same(`seed ${seed}`);
    const online = everyone().filter((id) => typeof id === "string").length;
    // The Library gains two artists known only from streams: theirs merge into its own.
    addTrack(db, { title: "Now here", artist: "Online 0 & Online 1", album: "New" });
    addTrack(db, { title: "Now here too", artist: "Online 0", album: "New" });
    relinkCredits(db, creditSplits());
    same(`seed ${seed}, merged`);
    assert.ok(everyone().filter((id) => typeof id === "string").length < online);
    // An artist's songs are filed under another: the first artist is gone.
    db.run(sql`UPDATE tracks SET artist_credit = 'B', artist_credits = NULL
      WHERE id IN (${files[0]!}, ${files[1]!}, ${files[2]!})`);
    relinkCredits(db, creditSplits());
    same(`seed ${seed}, retagged`);
  }
});

test("while the kept totals settle, the first plays come from the history", async () => {
  const { db } = await randomHistory(7);
  settle(db);
  const ids = playedArtistTotals(db, { from: null, to: inSeptember(28) }).map(({ id }) => id);
  const settled = byArtist(playedArtistFirstPlays(db, ids));
  db.run(sql`UPDATE played_songs SET state = 1 WHERE song = (SELECT min(song) FROM played_songs)`);
  assert.equal(keptArtistFirstPlays(db, ids), null);
  assert.deepEqual(byArtist(playedArtistFirstPlays(db, ids)), settled);
});

test("a settled Recap reads first plays in one statement and resolves no stream again", async () => {
  const { db } = await randomHistory(8);
  settle(db);
  const ids = playedArtistTotals(db, { from: null, to: inSeptember(28) }).map(({ id }) => id);
  const { queries } = traceQueries(db, () => playedArtistFirstPlays(db, ids));
  assert.equal(queries.length, 2, "whether the totals settled, and the first plays");
  assert.ok(queries[1]!.rows <= ids.length);
  assert.doesNotMatch(queries[1]!.plan.join("\n"), /SCAN (?!json_each)/);
});

test("a Recap read again restarts no pass", async () => {
  const { db } = await randomHistory(9);
  settle(db);
  const reads = readConnections(async () => asyncReadClient(db));
  const window = recapWindow({ kind: "year", year: 2026 });
  const read = (from: LibraryDatabase) => recapPlays(from, window);
  await replayRead(reads, read, () => 0);
  let passes = 0;
  runReplayPassesWith((run) => (passes++, run()));
  try {
    const again = await replayRead(reads, read, () => 0);
    assert.equal(passes, 1);
    assert.deepEqual(again.value, recapPlays(db, window));
  } finally {
    runReplayPassesWith((run) => run());
  }
});
