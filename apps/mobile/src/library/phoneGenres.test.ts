/** #2105: genre classification on the phone, through its service seams (fetch, turns, triggers). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { sql } from "drizzle-orm";
import { decideGenre, genreRecordingKey, type YtAlbumSong } from "@wave/core";
import {
  genreClassification,
  keepGenreClassification,
  trackGenreCopy,
} from "@wave/client/db/genreClassifications";
import { playEvents } from "@wave/client/db/schema";
import { keepStreamedGenre, streamedSongGenres } from "@wave/client/db/streamedGenres";
import {
  createGenreHostQueues,
  createRadioGenrePass,
  lastFmFills,
} from "@wave/client/genreClassifier";
import { addTrack, openTestDatabase, type TestDatabase } from "@wave/client/testing";

import * as Effect from "effect/Effect";
import { phoneGenres, startPhoneGenres, wakePhoneGenres } from "./phoneGenres.ts";

const song: YtAlbumSong = {
  videoId: "v1",
  title: "Night Drive",
  artists: ["Aurora Lane"],
  album: "Neon Roads",
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
  albumId: null,
};

/**
 * Deezer and Apple, faked: every Deezer search finds both songs on album 3, which has two
 * genres; Apple finds the songs [apple] names, with their genre, and nothing else.
 */
const deezer = (asked: string[], apple: Readonly<Record<string, string>> = {}) =>
  (async (input: string | URL | Request) => {
    const url = String(input);
    asked.push(url);
    if (url.startsWith("https://itunes.apple.com/")) {
      const term = new URL(url).searchParams.get("term") ?? "";
      const results = Object.entries(apple)
        .filter(([title]) => term.includes(title))
        .map(([title, genre], at) => ({
          wrapperType: "track",
          kind: "song",
          trackId: 21 + at,
          trackName: title,
          artistName: "Aurora Lane",
          collectionName: "Neon Roads",
          trackTimeMillis: 200_000,
          primaryGenreName: genre,
        }));
      return new Response(JSON.stringify({ resultCount: results.length, results }), {
        status: 200,
      });
    }
    const body = url.includes("/search")
      ? {
          data: ["Night Drive", "Downloaded Song"].map((title, at) => ({
            id: 11 + at,
            title,
            duration: 200,
            artist: { name: "Aurora Lane" },
            album: { id: 3, title: "Neon Roads" },
          })),
        }
      : { id: 3, genres: { data: [{ name: "Pop" }, { name: "Eletrônica" }] } };
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof globalThis.fetch;

/** The phone's free turns, held until the test gives them; [step] lets what one starts run. */
const heldTurns = (
  step: () => Promise<void> = () => new Promise((resolve) => setTimeout(resolve, 1)),
) => {
  const waiting: (() => void)[] = [];
  return {
    turn: () => new Promise<void>((resolve) => waiting.push(resolve)),
    waiting: () => waiting.length,
    /** Gives turns, letting what each one starts run, until [done] (5 s at most: Deezer's queue spaces lookups). */
    giveUntil: async (done: () => boolean) => {
      const until = Date.now() + 5_000;
      while (!done() && Date.now() < until) {
        waiting.shift()?.();
        await step();
      }
      assert.ok(done(), "the pass didn't get there");
    },
  };
};

const countedStream = (db: TestDatabase, videoId: string, streamed: YtAlbumSong) =>
  db
    .insert(playEvents)
    .values({
      videoId,
      streamedSong: streamed,
      counted: true,
      startedAt: 1,
      listenedMs: 120_000,
      durationMs: 200_000,
      endReason: "completed",
    })
    .run();

const keyOf = (title: string, album: string | null) =>
  genreRecordingKey({ title, credit: "Aurora Lane", album, durationMs: 200_000 })!;

test("a streamed and a downloaded song with no genre get a classification with evidence, on free turns only", async () => {
  const db = await openTestDatabase();
  countedStream(db, "v1", song);
  addTrack(db, {
    title: "Downloaded Song",
    artist: "Aurora Lane",
    album: "Neon Roads",
    durationMs: 200_000,
  });
  const asked: string[] = [];
  const turns = heldTurns();
  const started = startPhoneGenres({
    db,
    enabled: () => true,
    idle: () => true,
    turn: turns.turn,
    appleGapMs: 0,
    fetch: deezer(asked),
  });
  for (let at = 0; at < 20; at++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(asked.length, 0, "nothing is read or asked before a free turn");
  assert.equal(turns.waiting(), 1);

  const stream = keyOf("Night Drive", "Neon Roads");
  const download = keyOf("Downloaded Song", "Neon Roads");
  await turns.giveUntil(
    () => genreClassification(db, stream) !== null && genreClassification(db, download) !== null,
  );
  const pass = await started;
  void turns.giveUntil(() => true);
  const stopping = pass.stop();
  await turns.giveUntil(() => turns.waiting() === 0);
  await stopping;

  for (const key of [stream, download]) {
    const stored = genreClassification(db, key);
    assert.equal(stored?.outcome, "provisional");
    assert.deepEqual(stored?.genres, ["Pop", "Eletrônica"]);
    assert.deepEqual(
      stored?.evidence.map((used) => [used.source, used.scope]),
      [["deezer", "albumEdition"]],
    );
  }
  assert.ok(
    asked.every(
      (url) =>
        url.startsWith("https://api.deezer.com/") || url.startsWith("https://itunes.apple.com/"),
    ),
  );
  assert.deepEqual(streamedSongGenres(db, ["v1"]), [], "a provisional genre isn't shown");
  const filed = db.get<{ genreId: number | null }>(
    sql`SELECT genre_id AS "genreId" FROM tracks WHERE title = 'Downloaded Song'`,
  )!;
  assert.equal(filed.genreId, null, "a provisional genre doesn't reach the synced genre");
});

test("a stream's earlier Deezer genre is kept beside its classification", async () => {
  const db = await openTestDatabase();
  countedStream(db, "v1", song);
  keepStreamedGenre(db, "v1", "Rock");
  const turns = heldTurns();
  const started = startPhoneGenres({
    db,
    enabled: () => true,
    idle: () => true,
    turn: turns.turn,
    appleGapMs: 0,
    fetch: deezer([]),
  });
  await turns.giveUntil(() => genreClassification(db, keyOf("Night Drive", "Neon Roads")) !== null);
  void (await started).stop();
  await turns.giveUntil(() => turns.waiting() === 0);
  assert.deepEqual(streamedSongGenres(db, ["v1"]), [{ id: "v1", genre: "Rock" }]);
});

test("a decision that takes written genres off a Library song tells the Library", async () => {
  const db = await openTestDatabase();
  const trackId = addTrack(db, {
    title: "Old Song",
    artist: "Aurora Lane",
    album: "Neon Roads",
    durationMs: 200_000,
  });
  const key = keyOf("Old Song", "Neon Roads");
  const confirmed = decideGenre({
    claims: [
      {
        source: "store",
        origin: "store",
        version: "1",
        rights: "terms",
        scope: "recording",
        reliable: true,
        genres: ["Jazz"],
      },
    ],
  });
  assert.equal(confirmed.outcome, "confirmed");
  // Confirmed under older rules: written to the song, and decided again now.
  keepGenreClassification(db, key, [trackGenreCopy(trackId)], confirmed, "older rules", 0);
  assert.equal(genreClassification(db, key)?.shown?.[0], "Jazz");
  const edited: (readonly number[])[] = [];
  const turns = heldTurns();
  const started = startPhoneGenres({
    db,
    enabled: () => true,
    idle: () => true,
    turn: turns.turn,
    appleGapMs: 0,
    fetch: deezer([]),
    edited: ({ trackIds }) => edited.push(trackIds),
  });
  await turns.giveUntil(() => edited.length > 0);
  void (await started).stop();
  await turns.giveUntil(() => turns.waiting() === 0);
  assert.deepEqual(edited, [[trackId]]);
  assert.equal(genreClassification(db, key)?.shown, null);
});

test("Apple's strict match confirms a downloaded song's genre, written to the song", async () => {
  const db = await openTestDatabase();
  const trackId = addTrack(db, {
    title: "Downloaded Song",
    artist: "Aurora Lane",
    album: "Neon Roads",
    durationMs: 200_000,
  });
  const asked: string[] = [];
  const edited: (readonly number[])[] = [];
  const turns = heldTurns();
  const started = startPhoneGenres({
    db,
    enabled: () => true,
    idle: () => true,
    turn: turns.turn,
    appleGapMs: 0,
    fetch: deezer(asked, { "Downloaded Song": "Rock" }),
    edited: ({ trackIds }) => edited.push(trackIds),
  });
  await turns.giveUntil(() => edited.length > 0);
  void (await started).stop();
  await turns.giveUntil(() => turns.waiting() === 0);
  const stored = genreClassification(db, keyOf("Downloaded Song", "Neon Roads"));
  assert.equal(stored?.outcome, "confirmed");
  assert.equal(stored?.genres[0], "Rock");
  assert.ok(stored?.evidence.some((used) => used.source === "apple"));
  assert.deepEqual(edited, [[trackId]]);
  const filed = db.get<{ genre: string | null }>(
    sql`SELECT g.name AS genre FROM tracks t LEFT JOIN genres g ON g.id = t.genre_id
      WHERE t.id = ${trackId}`,
  )!;
  assert.equal(filed.genre, "Rock", "a confirmed genre reaches the synced genre");
  assert.ok(asked.some((url) => url.startsWith("https://itunes.apple.com/")));
});

test("a counted play, a scan, a download or Fix Song wakes the pass on a free turn", async () => {
  const wakes: (boolean | undefined)[] = [];
  let scanning = false;
  const plays = new Set<() => void>();
  const library = new Set<() => void>();
  const subscribe = (listeners: Set<() => void>) => (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  const turns = heldTurns();
  const stop = wakePhoneGenres(
    { wake: (played) => wakes.push(played) },
    { plays: subscribe(plays), library: subscribe(library) },
    turns.turn,
    () => !scanning,
  );
  for (const listener of plays) listener();
  for (const listener of library) listener();
  assert.deepEqual(wakes, [], "a wake waits for a free turn");
  await turns.giveUntil(() => wakes.length === 2);
  assert.deepEqual(wakes, [true, undefined]);
  // A scan's saves take no turn each; a counted play still does, and so does the scan's end.
  scanning = true;
  for (const listener of library) listener();
  assert.equal(turns.waiting(), 0);
  for (const listener of plays) listener();
  await turns.giveUntil(() => wakes.length === 3);
  scanning = false;
  for (const listener of library) listener();
  await turns.giveUntil(() => wakes.length === 4);
  assert.deepEqual(wakes.slice(2), [true, undefined]);
  stop();
  for (const listener of library) listener();
  assert.equal(turns.waiting(), 0);
});

test("the service starts the pass with its triggers, and stopping it stops both", async () => {
  const wakes: (boolean | undefined)[] = [];
  let stops = 0;
  const library = new Set<() => void>();
  const service = phoneGenres(() =>
    Effect.succeed({
      wake: (played?: boolean) => void wakes.push(played),
      stop: async () => void stops++,
    }),
  );
  const stop = await Effect.runPromise(
    service.start({
      enabled: () => true,
      idle: () => true,
      turn: async () => {},
      triggers: {
        plays: () => () => {},
        library: (listener) => {
          library.add(listener);
          return () => void library.delete(listener);
        },
      },
    }),
  );
  for (const listener of library) listener();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(wakes, [undefined]);
  stop();
  assert.equal(library.size, 0);
  assert.equal(stops, 1);
});

test("during a scan the backlog waits, and a counted play and a radio are still answered", async () => {
  const db = await openTestDatabase();
  for (const title of ["Downloaded Song", "Another Song"])
    addTrack(db, { title, artist: "Aurora Lane", album: "Neon Roads", durationMs: 200_000 });
  const stored = (title: string) => genreClassification(db, keyOf(title, "Neon Roads"));
  let scanning = true;
  const turns = heldTurns();
  const started = startPhoneGenres({
    db,
    enabled: () => true,
    idle: () => !scanning,
    turn: turns.turn,
    appleGapMs: 0,
    fetch: deezer([]),
  });
  await turns.giveUntil(() => turns.waiting() === 0);
  const pass = await started;
  for (let at = 0; at < 20; at++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(turns.waiting(), 0, "nothing of the backlog asks for a turn");

  countedStream(db, "v1", song);
  pass.wake(true);
  await turns.giveUntil(() => stored("Night Drive") !== null);

  const radio = createRadioGenrePass(db, {
    sources: [],
    queues: createGenreHostQueues(),
  })({
    opening: [{ ...song, videoId: "v2", title: "Radio Song" }],
    reserve: [],
    signal: new AbortController().signal,
    enabled: () => true,
    turn: turns.turn,
    progress: () => {},
  });
  await turns.giveUntil(() => stored("Radio Song") !== null);
  await radio;
  assert.equal(stored("Downloaded Song"), null);
  assert.equal(stored("Another Song"), null);

  scanning = false;
  pass.wake();
  await turns.giveUntil(
    () => stored("Downloaded Song") !== null && stored("Another Song") !== null,
  );
  void pass.stop();
  await turns.giveUntil(() => turns.waiting() === 0);
});

test("a scan that starts midway through a song stops it there, and its end finishes it", async (t) => {
  // Read before the clock is the test's own.
  await lastFmFills();
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  const db = await openTestDatabase();
  for (const title of ["Downloaded Song", "Another Song"])
    addTrack(db, { title, artist: "Aurora Lane", album: "Neon Roads", durationMs: 200_000 });
  const decided = () =>
    db.all(sql`SELECT recording FROM genre_classifications`).length +
    db.all(sql`SELECT track_id FROM track_genre_decisions`).length;
  const asked: string[] = [];
  const answer = deezer(asked);
  const failed: unknown[] = [];
  let scanning = false;
  let scans = 0;
  const turns = heldTurns(async () => {
    t.mock.timers.tick(10);
    await new Promise((resolve) => setImmediate(resolve));
  });
  const started = startPhoneGenres({
    db,
    enabled: () => true,
    idle: () => !scanning,
    turn: turns.turn,
    appleGapMs: 0,
    fetch: ((...args) => {
      if (scans++ === 0) scanning = true;
      return answer(...args);
    }) as typeof globalThis.fetch,
    failed: (_source, cause) => failed.push(cause),
  });
  await turns.giveUntil(() => asked.length === 1);
  const pass = await started;
  // Longer than Deezer's gap between two requests.
  const until = Date.now() + 1_000;
  await turns.giveUntil(() => Date.now() > until);
  assert.equal(asked.length, 1, "no request follows the one under way");
  assert.equal(decided(), 0, "and nothing is decided");
  assert.deepEqual(failed, []);

  // A play counted during the scan: its stream is the listener's, whatever the scan does.
  countedStream(db, "v1", song);
  pass.wake(true);
  await turns.giveUntil(() => genreClassification(db, keyOf("Night Drive", "Neon Roads")) !== null);
  assert.equal(genreClassification(db, keyOf("Downloaded Song", "Neon Roads")), null);

  scanning = false;
  pass.wake();
  await turns.giveUntil(
    () =>
      genreClassification(db, keyOf("Downloaded Song", "Neon Roads")) !== null &&
      genreClassification(db, keyOf("Another Song", "Neon Roads")) !== null,
  );
  assert.deepEqual(failed, []);
  void pass.stop();
  await turns.giveUntil(() => turns.waiting() === 0);
});

test("a stopped pass asks for no turn when a failed lookup's wait would have ended", async (t) => {
  await lastFmFills();
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  const db = await openTestDatabase();
  addTrack(db, { title: "Downloaded Song", artist: "Aurora Lane", durationMs: 200_000 });
  const step = async () => {
    t.mock.timers.tick(10);
    await new Promise((resolve) => setImmediate(resolve));
  };
  const turns = heldTurns(step);
  let failures = 0;
  const started = startPhoneGenres({
    db,
    enabled: () => true,
    idle: () => true,
    turn: turns.turn,
    appleGapMs: 0,
    fetch: (() => Promise.reject(new Error("offline"))) as typeof globalThis.fetch,
    failed: () => failures++,
  });
  await turns.giveUntil(() => failures > 0);
  const pass = await started;
  const settled = Date.now() + 2_000;
  await turns.giveUntil(() => Date.now() > settled && turns.waiting() === 0);
  await pass.stop();
  t.mock.timers.tick(24 * 60 * 60_000);
  for (let at = 0; at < 20; at++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(turns.waiting(), 0);
});
