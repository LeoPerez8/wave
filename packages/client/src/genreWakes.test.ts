/// <reference types="node" />
/** What a wake of the background genre pass does again while a genre host is paused (#2892). */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  APPLE_GENRE_SOURCE,
  DEEZER_GENRE_SOURCE,
  GENRE_HOST_PAUSE_MS,
  genreLookupRetryMs,
  genreRecordingKey,
  type GenreSourceAnswer,
  type GenreSourceVersion,
  type YtAlbumSong,
} from "@wave/core";
import { sql } from "drizzle-orm";
import {
  createGenreClassifier,
  confirmedTrackGenre,
  createGenreHostQueues,
  createRadioGenrePass,
  startGenrePass,
  type GenreCopy,
  type GenreSource,
} from "./genreClassifier.ts";
import { databaseWrites } from "./db/libraryQueries.ts";
import { playEvents } from "./db/schema.ts";
import {
  addTrack,
  openTestDatabase,
  reopenTestDatabase,
  type TestDatabase,
} from "./db/testDatabase.ts";

const DEEZER = "deezer.test";
const APPLE = "apple.test";

const song = (videoId: string, title = `Stream ${videoId}`): YtAlbumSong => ({
  videoId,
  title,
  artists: [`Band ${videoId}`],
  album: null,
  durationMs: 180_000,
  artworkUrl: null,
  explicit: false,
  albumId: null,
});

/** The two hosts, each up or down, and a clock: what outlives a restart of Wave. */
const world = () => ({
  now: 0,
  up: { [DEEZER]: false, [APPLE]: false } as Record<string, boolean>,
  asked: [] as string[],
  songs: new Map<string, YtAlbumSong>(),
});
type World = ReturnType<typeof world>;

const sourcesOf = (w: World, deezer: GenreSourceVersion): GenreSource[] => {
  const source = (
    version: GenreSourceVersion,
    host: string,
    finding: GenreSourceAnswer["finding"],
  ): GenreSource => ({
    source: version,
    host,
    ask: async (recording, _request, at) => {
      w.asked.push(`${version.source} ${recording.title}`);
      if (!w.up[host]) throw new Error("offline");
      return { ...version, checkedAt: at, finding } as GenreSourceAnswer;
    },
  });
  return [
    source(deezer, DEEZER, { albumId: 1, albumGenres: ["Rock"], artistAlbumGenres: [] }),
    source(APPLE_GENRE_SOURCE, APPLE, { trackIds: [1], genreNames: ["Hard Rock"] }),
  ];
};

/** One run of Wave: new queues and a new pass over [db]. */
const launch = (w: World, db: TestDatabase, deezer: GenreSourceVersion = DEEZER_GENRE_SOURCE) => {
  const sources = sourcesOf(w, deezer);
  const queues = createGenreHostQueues({
    now: () => w.now,
    sleep: async () => {},
    gapMs: { [DEEZER]: 0, [APPLE]: 0 },
  });
  const classified: string[] = [];
  let onClassify: ((copy: GenreCopy) => void) | null = null;
  const failed: unknown[] = [];
  let resting = new Set<{ readonly until: number; readonly wake: () => void }>();
  let turns = 0;
  let onTurn: (() => void) | null = null;
  let idle = true;
  const turn = () => {
    turns++;
    onTurn?.();
    return Promise.resolve();
  };
  const classifier = createGenreClassifier({ db, sources, queues, now: () => w.now, turn });
  const pass = startGenrePass({
    db,
    classifier: {
      classify: (copy, batch) => {
        classified.push(copy.recording.title);
        onClassify?.(copy);
        return classifier.classify(copy, batch);
      },
    },
    sources: sources.map(({ source }) => source),
    streamedSongs: (ids) =>
      new Map(ids.flatMap((id) => (w.songs.has(id) ? [[id, w.songs.get(id)!]] : []))),
    enabled: () => true,
    idle: () => idle,
    reopensAt: queues.reopensAt,
    now: () => w.now,
    sleep: (ms, signal?: AbortSignal) =>
      ms === 0
        ? turn()
        : new Promise((wake) => {
            const timer = { until: w.now + ms, wake };
            resting.add(timer);
            signal?.addEventListener("abort", () => resting.delete(timer));
          }),
    failed: (cause) => failed.push(cause),
  });
  const settle = async () => {
    for (let last = -1; last !== turns;) {
      last = turns;
      for (let at = 0; at < 100; at++) await new Promise((resolve) => setImmediate(resolve));
    }
    assert.deepEqual(failed, []);
  };
  return {
    pass,
    queues,
    sources,
    settle,
    onClassify: (hear: (copy: GenreCopy) => void) => {
      onClassify = hear;
    },
    onTurn: (hear: (() => void) | null) => {
      onTurn = hear;
    },
    setIdle: (value: boolean) => {
      idle = value;
    },
    /** The timers the pass has running. */
    timers: () => resting.size,
    /** What was classified and asked since the last call. */
    did: () => ({ classified: classified.splice(0), asked: w.asked.splice(0) }),
    /** Lets [ms] pass, waking what waited for it. */
    pass_ms: async (ms: number) => {
      w.now += ms;
      const all = [...resting];
      resting = new Set(all.filter(({ until }) => until > w.now));
      for (const { until, wake } of all) if (until <= w.now) wake();
      await settle();
    },
  };
};

/** Every genre and decision the Library and the streams end with. */
const outcome = (db: TestDatabase) => ({
  tracks: db.all(sql`SELECT t.title, g.name AS genre, t.genres, d.rules, d.own, d.genre AS beside,
      d.confirmed, d.origin, d.offer FROM tracks t LEFT JOIN genres g ON g.id = t.genre_id
      LEFT JOIN track_genre_decisions d ON d.track_id = t.id ORDER BY t.id`),
  decisions: db.all(sql`SELECT c.copy, c.recording, k.rules, k.outcome, k.reason, k.genres, k.style,
      k.shown, k.artist FROM genre_copies c JOIN genre_classifications k ON k.recording = c.recording
      ORDER BY c.copy`),
});

const addSongs = (db: TestDatabase, count: number) =>
  Array.from({ length: count }, (_, at) =>
    addTrack(db, { title: `Song ${at}`, artist: `Artist ${at}` }),
  );

const play = (db: TestDatabase, videoId: string, startedAt: number) =>
  db
    .insert(playEvents)
    .values({
      videoId,
      counted: true,
      startedAt,
      listenedMs: 60_000,
      durationMs: 180_000,
      endReason: "completed",
    })
    .run();

/** What a run whose hosts never failed ends with, for a Library [fill]ed the same way. */
const undisturbed = async (
  fill: (db: TestDatabase, w: World) => void,
  deezer?: GenreSourceVersion,
) => {
  const w = world();
  w.up = { [DEEZER]: true, [APPLE]: true };
  const db = await openTestDatabase();
  fill(db, w);
  const run = launch(w, db, deezer);
  await run.settle();
  await run.pass.stop();
  return outcome(db);
};

/** Long enough for every lookup that failed once or twice to be made again. */
const recover = async (w: World, run: ReturnType<typeof launch>) => {
  w.up = { [DEEZER]: true, [APPLE]: true };
  await run.pass_ms(24 * 60 * 60_000);
  run.pass.wake();
  await run.settle();
};

test("with every host paused, a wake classifies, asks and writes nothing", async () => {
  const w = world();
  const db = await openTestDatabase();
  addSongs(db, 60);
  for (let at = 0; at < 20; at++) {
    w.songs.set(`v${at}`, song(`v${at}`));
    play(db, `v${at}`, at + 1);
  }
  const run = launch(w, db);
  await run.settle();
  assert.equal(run.did().classified.length, 80, "each song is decided once from what is known");
  const before = outcome(db);
  const writes = databaseWrites(db);
  for (const played of [false, true, false]) {
    run.pass.wake(played);
    await run.settle();
    assert.deepEqual(run.did(), { classified: [], asked: [] });
  }
  assert.equal(databaseWrites(db), writes);
  assert.deepEqual(outcome(db), before);
  await run.pass.stop();
});

test("a reopened host is tried with one song, and the rest wait while it still fails", async () => {
  const w = world();
  const db = await openTestDatabase();
  addSongs(db, 60);
  const run = launch(w, db);
  await run.settle();
  run.did();
  for (let round = 0; round < 3; round++) {
    await run.pass_ms(GENRE_HOST_PAUSE_MS);
    const { classified, asked } = run.did();
    assert.equal(classified.length, 1, `round ${round}`);
    assert.equal(new Set(asked.map((it) => it.split(" ")[0])).size, asked.length, "once per host");
    assert.ok(asked.length >= 1);
    assert.ok(run.queues.reopensAt() !== null, "paused again");
  }
  await recover(w, run);
  await run.pass.stop();
  assert.deepEqual(outcome(db), await undisturbed((other) => void addSongs(other, 60)));
});

test("one host back: each song gets that source alone, then the other when it is back", async () => {
  const w = world();
  const db = await openTestDatabase();
  addSongs(db, 20);
  const run = launch(w, db);
  await run.settle();
  run.did();
  w.up[DEEZER] = true;
  await run.pass_ms(2 * 60 * 60_000);
  run.pass.wake();
  await run.settle();
  const first = run.did();
  assert.equal(first.asked.filter((it) => it.startsWith("deezer")).length, 20);
  assert.ok(first.asked.filter((it) => it.startsWith("apple")).length <= 2);
  run.pass.wake();
  await run.settle();
  assert.deepEqual(run.did(), { classified: [], asked: [] });
  await recover(w, run);
  const second = run.did();
  assert.equal(second.asked.filter((it) => it.startsWith("apple")).length, 20);
  assert.equal(second.asked.filter((it) => it.startsWith("deezer")).length, 0);
  await run.pass.stop();
  assert.deepEqual(outcome(db), await undisturbed((other) => void addSongs(other, 20)));
});

const retag = (db: TestDatabase, id: number, genre: string | null) => {
  if (genre !== null)
    db.run(sql`INSERT INTO genres (key, name, sort) VALUES (${genre.toLowerCase()}, ${genre}, ${genre.toLowerCase()})
      ON CONFLICT (key) DO NOTHING`);
  db.run(sql`UPDATE tracks SET genres = NULL, genre_id = (SELECT id FROM genres WHERE name = ${genre})
    WHERE id = ${id}`);
};

for (const [change, edit, only] of [
  ["an edited tag", (db, ids) => retag(db, ids[3]!, "Jazz"), ["Song 3"]],
  ["a tag taken off", (db, ids) => retag(db, ids[0]!, null), ["Song 0"]],
  [
    "an edited title",
    (db, ids) => db.run(sql`UPDATE tracks SET title = 'Other' WHERE id = ${ids[5]!}`),
    ["Other"],
  ],
  ["a new song", (db) => void addTrack(db, { title: "New", artist: "Newcomer" }), ["New"]],
] as readonly [string, (db: TestDatabase, ids: readonly number[]) => void, readonly string[]][])
  test(`${change} during a pause is classified alone, and ends with today's genres`, async () => {
    const fill = (db: TestDatabase) => {
      const ids = addSongs(db, 20);
      retag(db, ids[0]!, "Pop");
      return ids;
    };
    const w = world();
    const db = await openTestDatabase();
    const ids = fill(db);
    const run = launch(w, db);
    await run.settle();
    run.did();
    edit(db, ids);
    run.pass.wake();
    await run.settle();
    assert.deepEqual(run.did(), { classified: only, asked: [] });
    await recover(w, run);
    await run.pass.stop();
    assert.deepEqual(outcome(db), await undisturbed((other) => edit(other, fill(other))));
  });

test("a stream whose song changed during a pause is classified again", async () => {
  const w = world();
  const db = await openTestDatabase();
  for (const id of ["a", "b"]) {
    w.songs.set(id, song(id));
    play(db, id, 1);
  }
  addSongs(db, 10);
  const run = launch(w, db);
  await run.settle();
  run.did();
  play(db, "a", 2);
  w.songs.set("b", song("b", "Renamed"));
  play(db, "b", 3);
  run.pass.wake(true);
  await run.settle();
  assert.deepEqual(run.did(), { classified: ["Renamed"], asked: [] });
  await run.pass.stop();
});

test("new rules, and a restart, during a pause start from what is stored and end the same", async () => {
  const next = { ...DEEZER_GENRE_SOURCE, version: "deezer/next" };
  const w = world();
  let db = await openTestDatabase();
  addSongs(db, 20);
  let run = launch(w, db);
  await run.settle();
  await run.pass.stop();
  run.did();
  // The same store: what the older rules left waiting isn't left waiting by the new ones.
  run = launch(w, db, next);
  await run.settle();
  assert.equal(run.did().classified.length, 20);
  await run.pass.stop();
  db = await reopenTestDatabase(db);
  run = launch(w, db, next);
  await run.settle();
  assert.equal(run.did().classified.length, 20, "a restart decides each pending song once");
  await recover(w, run);
  await run.pass.stop();
  assert.deepEqual(outcome(db), await undisturbed((other) => void addSongs(other, 20), next));
});

test("what a radio left unanswered isn't classified again by the pass until its host opens", async () => {
  const w = world();
  const db = await openTestDatabase();
  addSongs(db, 6);
  const run = launch(w, db);
  await run.settle();
  w.songs.set("r", song("r"));
  await createRadioGenrePass(db, { sources: run.sources, queues: run.queues })({
    opening: [song("r")],
    reserve: [],
    enabled: () => true,
    signal: new AbortController().signal,
    progress: () => {},
  });
  play(db, "r", 1);
  run.did();
  run.pass.wake(true);
  await run.settle();
  assert.deepEqual(run.did(), { classified: [], asked: [] });
  await recover(w, run);
  await run.pass.stop();
  assert.ok(run.did().classified.includes("Stream r"));
});

test("a tag edited while its song is being decided isn't recorded as decided", async () => {
  const w = world();
  w.up = { [DEEZER]: true, [APPLE]: true };
  const db = await openTestDatabase();
  const [id] = addSongs(db, 1);
  const run = launch(w, db);
  let edited = false;
  run.onClassify(() => {
    if (edited) return;
    edited = true;
    // After the first read, before the decision is kept.
    void Promise.resolve().then(async () => {
      while (w.asked.length === 0) await Promise.resolve();
      retag(db, id!, "Jazz");
    });
  });
  await run.settle();
  run.pass.wake();
  await run.settle();
  await run.pass.stop();
  const fresh = await undisturbed((other) => retag(other, addSongs(other, 1)[0]!, "Jazz"));
  assert.deepEqual(outcome(db).tracks, fresh.tracks);
});

test("wakes that keep coming while the backlog is read don't stop the pass", async () => {
  const w = world();
  w.up = { [DEEZER]: true, [APPLE]: true };
  const db = await openTestDatabase();
  addSongs(db, 40);
  const run = launch(w, db);
  run.onClassify(() => {
    queueMicrotask(() => run.pass.wake());
  });
  await run.settle();
  await run.pass.stop();
  assert.equal(new Set(run.did().classified).size, 40);
});

/** A run whose streams each wait for a source that failed them, known to from the last wake. */
const waitingRun = async () => {
  const w = world();
  const db = await openTestDatabase();
  for (const id of ["a", "b", "c", "d"]) {
    w.songs.set(id, song(id));
    play(db, id, 1);
  }
  const run = launch(w, db);
  await run.settle();
  run.pass.wake();
  await run.settle();
  run.did();
  w.up = { [DEEZER]: true, [APPLE]: true };
  return { w, run };
};

for (const [name, ms] of [
  ["a host that reopens", GENRE_HOST_PAUSE_MS],
  ["a failed lookup's wait that ends", 3 * GENRE_HOST_PAUSE_MS],
] as const)
  test(`${name} while the backlog is read is noticed without another wake`, async () => {
    const { w, run } = await waitingRun();
    if (ms > GENRE_HOST_PAUSE_MS) {
      // Each host answers again, so only the lookups' own waits are left.
      for (const host of [DEEZER, APPLE]) {
        w.now = run.queues.reopensAt() ?? w.now;
        await run.queues.run(host, async () => "ok");
      }
      assert.equal(run.queues.reopensAt(), null);
      run.pass.wake();
      await run.settle();
      run.did();
    }
    run.onTurn(() => {
      // The first turn of the read: the streams were already looked through and left out.
      run.onTurn(null);
      w.now += ms;
    });
    run.pass.wake();
    await run.settle();
    assert.ok(run.did().asked.length > 0);
    await run.pass.stop();
  });

test("songs decided while a host was paused are asked again when it reopened before the round ended", async () => {
  const w = world();
  const db = await openTestDatabase();
  addSongs(db, 30);
  const run = launch(w, db);
  let count = 0;
  run.onClassify(() => {
    if (++count !== 20) return;
    w.now += 3 * GENRE_HOST_PAUSE_MS;
    w.up = { [DEEZER]: true, [APPLE]: true };
  });
  await run.settle();
  await run.pass.stop();
  assert.deepEqual(outcome(db), await undisturbed((other) => void addSongs(other, 30)));
});

test("after a pause the listener's own lookups keep three tries; a refusal still pauses at once", async () => {
  const w = world();
  const db = await openTestDatabase();
  const ids = addSongs(db, 8);
  const run = launch(w, db);
  await run.settle();
  run.did();
  w.now += 24 * 60 * 60_000;
  const fix = (at: number) => {
    const { path } = db.get<{ path: string }>(sql`SELECT path FROM tracks WHERE id = ${ids[at]!}`)!;
    return confirmedTrackGenre({ db, path, lookUp: () => true }, run);
  };
  for (const at of [0, 1, 2]) {
    assert.ok(run.queues.open(DEEZER), `try ${at}`);
    await fix(at);
  }
  assert.ok(!run.queues.open(DEEZER));
  w.now += 24 * 60 * 60_000;
  await createRadioGenrePass(
    db,
    run,
  )({
    opening: [song("r")],
    reserve: [],
    enabled: () => true,
    signal: new AbortController().signal,
    progress: () => {},
  });
  assert.ok(run.queues.open(DEEZER), "nor does a radio's first failure close it");
  // The pass is on its one try again.
  run.pass.wake();
  await run.settle();
  assert.ok(!run.queues.open(DEEZER));
  assert.equal(w.asked.filter((it) => it.startsWith("deezer")).length, 5);
  await run.pass.stop();
});

test("a title rescanned while its song is being decided isn't recorded with the old decision", async () => {
  const w = world();
  w.up = { [DEEZER]: true, [APPLE]: true };
  const db = await openTestDatabase();
  const [id] = addSongs(db, 1);
  const run = launch(w, db);
  let turnsAfterAnswer = 0;
  run.onTurn(() => {
    // The last turn before the decision is kept: both answers are in.
    if (w.asked.length === 2 && ++turnsAfterAnswer === 2)
      db.run(sql`UPDATE tracks SET title = 'Rescanned' WHERE id = ${id!}`);
  });
  await run.settle();
  await run.pass.stop();
  assert.ok(turnsAfterAnswer >= 2);
  assert.ok(run.did().classified.includes("Rescanned"), "decided again without another wake");
  const fresh = await undisturbed((other) =>
    other.run(sql`UPDATE tracks SET title = 'Rescanned' WHERE id = ${addSongs(other, 1)[0]!}`),
  );
  assert.deepEqual(outcome(db), fresh);
});

test("a scan that starts while the backlog is read stops the reading and classifies nothing", async () => {
  const w = world();
  w.up = { [DEEZER]: true, [APPLE]: true };
  const db = await openTestDatabase();
  const run = launch(w, db);
  await run.settle();
  addSongs(db, 3);
  let turns = 0;
  run.onTurn(() => {
    turns++;
    run.setIdle(false);
  });
  run.pass.wake();
  await run.settle();
  assert.deepEqual(run.did(), { classified: [], asked: [] });
  assert.equal(turns, 1, "no page is read after the scan starts");
  run.onTurn(null);
  run.setIdle(true);
  run.pass.wake();
  await run.settle();
  assert.equal(new Set(run.did().classified).size, 3);
  await run.pass.stop();
});

/** Fix Songs on one song, where [meanwhile] runs during each lookup; Apple knows each title's genre. */
const fixWhile = async (meanwhile: (db: TestDatabase, id: number, lookup: number) => void) => {
  const db = await openTestDatabase();
  const id = addTrack(db, { title: "Before", artist: "Band" });
  const { path } = db.get<{ path: string }>(sql`SELECT path FROM tracks WHERE id = ${id}`)!;
  const genres: Record<string, string> = { Before: "Grunge", After: "Synthpop", Third: "Ska" };
  const asked: string[] = [];
  const apple: GenreSource = {
    source: APPLE_GENRE_SOURCE,
    host: APPLE,
    ask: async ({ title }, _request, at) => {
      asked.push(title);
      meanwhile(db, id, asked.length);
      const finding = { trackIds: [asked.length], genreNames: [genres[title]!] };
      return { ...APPLE_GENRE_SOURCE, checkedAt: at, finding } as GenreSourceAnswer;
    },
  };
  const queues = createGenreHostQueues({ sleep: async () => {}, gapMs: { [APPLE]: 0 } });
  const found = await confirmedTrackGenre(
    { db, path, lookUp: () => true },
    { sources: [apple], queues },
  );
  return { found, asked };
};
const retitle = (db: TestDatabase, id: number, title: string) =>
  db.run(sql`UPDATE tracks SET title = ${title} WHERE id = ${id}`);

test("Fix Songs never takes the genre of the title a song had before its lookup", async () => {
  assert.deepEqual(await fixWhile(() => {}), {
    found: { ok: true, value: "Grunge" },
    asked: ["Before"],
  });
  assert.deepEqual(
    await fixWhile((db, id) => retitle(db, id, "After")),
    { found: { ok: true, value: "Synthpop" }, asked: ["Before", "After"] },
    "looked up once more, as it is now",
  );
  assert.deepEqual(
    await fixWhile((db, id, lookup) => retitle(db, id, lookup === 1 ? "After" : "Third")),
    { found: { ok: false }, asked: ["Before", "After"] },
    "changed again: left for another time",
  );
});

test("Fix Songs never gives a deleted song's genre to the one that took its path", async () => {
  const remove = (db: TestDatabase, id: number) => {
    const { path } = db.get<{ path: string }>(sql`SELECT path FROM tracks WHERE id = ${id}`)!;
    db.run(sql`DELETE FROM tracks WHERE id = ${id}`);
    return path;
  };
  assert.deepEqual(
    await fixWhile((db, id, lookup) => {
      if (lookup > 1) return;
      // Added first, so its id is another one.
      const other = addTrack(db, { title: "After", artist: "Band" });
      db.run(sql`UPDATE tracks SET path = ${remove(db, id)} WHERE id = ${other}`);
    }),
    { found: { ok: true, value: "Synthpop" }, asked: ["Before", "After"] },
  );
  assert.deepEqual(await fixWhile(remove), {
    found: { ok: true, value: null },
    asked: ["Before"],
  });
});

test("Fix Songs writes nothing over a tag the song got during its lookup", async () => {
  const { found } = await fixWhile((db, id) => retag(db, id, "Jazz"));
  assert.deepEqual(found, { ok: true, value: null });
});

test("a tagged song edited as its turn comes is decided from what it says now", async () => {
  const fill = (db: TestDatabase) => {
    const ids = addSongs(db, 2);
    for (const id of ids) retag(db, id, "Grunge");
    return ids;
  };
  const edit = (db: TestDatabase, [first, second]: readonly number[]) => {
    retag(db, first!, "Pop");
    retitle(db, second!, "Renamed");
  };
  const w = world();
  w.up = { [DEEZER]: true, [APPLE]: true };
  const db = await openTestDatabase();
  const ids = fill(db);
  const run = launch(w, db);
  run.onClassify(({ recording }) => {
    // The title changes before the song's turn, the tag just after the turn comes.
    if (recording.title === "Song 1") retitle(db, ids[1]!, "Renamed");
    else if (recording.title === "Song 0")
      run.onTurn(() => {
        run.onTurn(null);
        queueMicrotask(() => queueMicrotask(() => retag(db, ids[0]!, "Pop")));
      });
  });
  await run.settle();
  run.pass.wake();
  await run.settle();
  await run.pass.stop();
  const fresh = await undisturbed((other) => edit(other, fill(other)));
  assert.deepEqual(outcome(db), fresh);
  const kept = db.get<{ recording: string }>(
    sql`SELECT recording FROM track_genre_decisions WHERE track_id = ${ids[1]!}`,
  );
  const renamed = { title: "Renamed", credit: "Artist 1", album: "Song 1 (single)" };
  assert.equal(kept?.recording, genreRecordingKey({ ...renamed, durationMs: 180_000 }));
});

/** One song whose every lookup failed once, which pauses no host. */
const coolingRun = async () => {
  const w = world();
  const db = await openTestDatabase();
  addSongs(db, 1);
  const run = launch(w, db);
  await run.settle();
  assert.ok(run.did().asked.length > 0);
  assert.equal(run.queues.reopensAt(), null, "no host is paused");
  return { w, db, run };
};
const COOLDOWN = genreLookupRetryMs(1);

test("a lookup's own wait ends the pass's rest, with its host open and nothing waking it", async () => {
  const { w, db, run } = await coolingRun();
  w.up = { [DEEZER]: true, [APPLE]: true };
  await run.pass_ms(COOLDOWN - 1);
  assert.deepEqual(run.did(), { classified: [], asked: [] });
  await run.pass_ms(1);
  assert.ok(run.did().asked.length > 0);
  assert.deepEqual(outcome(db), await undisturbed((other) => void addSongs(other, 1)));
  assert.equal(run.timers(), 0, "nothing waits any more, so no timer runs");
  await run.pass.stop();
});

test("wakes during that rest leave one timer, and a stopped pass does nothing when it rings", async () => {
  const { run } = await coolingRun();
  for (let at = 0; at < 10; at++) {
    run.pass.wake();
    await run.settle();
  }
  assert.equal(run.timers(), 1);
  await run.pass.stop();
  assert.equal(run.timers(), 0, "stopping ends the timer too");
  await run.pass_ms(COOLDOWN);
  assert.deepEqual(run.did(), { classified: [], asked: [] });
});

test("an earlier time to wake replaces the timer under way", async () => {
  const { db, run } = await coolingRun();
  // Three failures in a row pause each host, which reopens before the first song's wait ends.
  addTrack(db, { title: "More", artist: "Other" });
  addTrack(db, { title: "Again", artist: "Another" });
  run.pass.wake();
  await run.settle();
  assert.ok(run.queues.reopensAt() !== null);
  assert.equal(run.timers(), 1);
  await run.pass.stop();
});

test("a song deleted during its lookup leaves nothing decided, and isn't looked at again", async () => {
  const w = world();
  w.up = { [DEEZER]: true, [APPLE]: true };
  const db = await openTestDatabase();
  const [id] = addSongs(db, 1);
  const run = launch(w, db);
  run.onTurn(() => {
    if (w.asked.length > 0) db.run(sql`DELETE FROM tracks WHERE id = ${id!}`);
  });
  await run.settle();
  assert.equal(run.did().classified.length, 1);
  assert.deepEqual(outcome(db), { tracks: [], decisions: [] });
  assert.deepEqual(db.all(sql`SELECT recording FROM genre_classifications`), []);
  await run.pass.stop();
});

test("a wait that ends while the app is in use is kept until it is idle", async () => {
  const { run } = await coolingRun();
  run.setIdle(false);
  await run.pass_ms(COOLDOWN);
  assert.deepEqual(run.did(), { classified: [], asked: [] });
  assert.equal(run.timers(), 1, "the usual look at whether it is idle");
  run.setIdle(true);
  await run.pass_ms(5_000);
  assert.ok(run.did().asked.length > 0);
  await run.pass.stop();
});

test("lookups that keep failing at different times wake the pass once per wait at most", async () => {
  const w = world();
  const db = await openTestDatabase();
  const run = launch(w, db);
  // Before each song these hosts answer something else, so none is ever paused.
  run.onClassify(() => {
    for (const host of [DEEZER, APPLE]) void run.queues.run(host, async () => "ok");
  });
  await run.settle();
  for (let at = 0; at < 8; at++) {
    addTrack(db, { title: `Late ${at}`, artist: `Artist ${at}` });
    run.pass.wake();
    await run.settle();
    await run.pass_ms(60_000);
  }
  run.did();
  const rounds: number[] = [];
  for (let minute = 0; minute < 300; minute++) {
    await run.pass_ms(60_000);
    if (run.did().asked.length > 0) rounds.push(w.now);
    assert.ok(run.timers() <= 2);
  }
  assert.ok(rounds.length >= 2, "they are tried again");
  for (const [at, round] of rounds.entries())
    if (at > 0) assert.ok(round - rounds[at - 1]! >= COOLDOWN, `round ${at}`);
  await run.pass.stop();
});
