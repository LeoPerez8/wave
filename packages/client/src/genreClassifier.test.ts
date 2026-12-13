/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  DEEZER_GENRE_SOURCE,
  decideGenre,
  genreClassificationVersion,
  genreRecordingKey,
  type GenreRecording,
  type GenreSourceAnswer,
  type YtAlbumSong,
} from "@wave/core";
import { sql } from "drizzle-orm";
import {
  GenreHostPaused,
  createGenreClassifier,
  createGenreHostQueues,
  deezerGenreSource,
  startGenrePass,
  type GenreSource,
} from "./genreClassifier.ts";
import {
  genreAnswers,
  genreClassification,
  keepGenreClassification,
  pendingGenreTracks,
  trackGenreCopy,
  trackGenreTag,
  videoGenreCopy,
} from "./db/genreClassifications.ts";
import { playEvents } from "./db/schema.ts";
import { streamedSongGenres } from "./db/streamedGenres.ts";
import {
  addTrack,
  openTestDatabase,
  reopenTestDatabase,
  type TestDatabase,
} from "./db/testDatabase.ts";

const SOURCES = [DEEZER_GENRE_SOURCE];
const VERSION = genreClassificationVersion(SOURCES);

/** A Deezer source that answers [genres] for every album and counts what it was asked. */
const fakeDeezer = (genres: readonly string[] = ["Rock"], fail = false) => {
  const asked: string[] = [];
  const source: GenreSource = {
    source: DEEZER_GENRE_SOURCE,
    host: "deezer.test",
    ask: async (recording, _signal, now): Promise<GenreSourceAnswer> => {
      asked.push(recording.title);
      if (fail) throw new Error("offline");
      return {
        source: "deezer",
        version: DEEZER_GENRE_SOURCE.version,
        checkedAt: now,
        finding: { albumId: 1, albumGenres: [...genres], artistAlbumGenres: [] },
      };
    },
  };
  return { source, asked };
};

const queues = () => createGenreHostQueues({ sleep: async () => {}, gapMs: { "deezer.test": 0 } });

const genreOf = (db: TestDatabase, trackId: number) =>
  db.get<{ genre: string | null }>(
    sql`SELECT g.name AS genre FROM tracks t LEFT JOIN genres g ON g.id = t.genre_id WHERE t.id = ${trackId}`,
  ).genre;

const recordingOf = (title: string, credit = "Aurora Lane"): GenreRecording => ({
  title,
  credit,
  album: `${title} (single)`,
  durationMs: 180_000,
});

const reliable = (genres: readonly string[]) =>
  decideGenre({
    claims: [
      {
        source: "store",
        origin: "store",
        version: "1",
        rights: "terms",
        scope: "recording",
        reliable: true,
        genres,
      },
    ],
  });

describe("createGenreHostQueues", () => {
  test("three failures in a row pause the host; an answer in between starts again", async () => {
    let now = 0;
    const hosts = createGenreHostQueues({ now: () => now, sleep: async () => {}, gapMs: { h: 0 } });
    const fail = () => hosts.run("h", async () => Promise.reject(new Error("down")));
    await assert.rejects(fail());
    await assert.rejects(fail());
    assert.equal(await hosts.run("h", async () => "ok"), "ok");
    await assert.rejects(fail());
    await assert.rejects(fail());
    await assert.rejects(fail(), /down/);
    await assert.rejects(
      hosts.run("h", async () => "late"),
      GenreHostPaused,
    );
    assert.equal(await hosts.run("other", async () => "other host"), "other host");
    now += 60 * 60_000;
    assert.equal(await hosts.run("h", async () => "back"), "back");
  });

  test("a lookup past its timeout fails, and lookups to one host are spaced", async () => {
    let now = 0;
    const waits: number[] = [];
    const controller = new AbortController();
    const hosts = createGenreHostQueues({
      now: () => now,
      sleep: async (ms) => {
        waits.push(ms);
        now += ms;
      },
      timeout: () => controller.signal,
      gapMs: { h: 400 },
    });
    const hanging = hosts.run("h", () => new Promise<never>(() => {}));
    controller.abort(new Error("timed out"));
    await assert.rejects(hanging, /timed out/);
    assert.equal(hosts.state("h").failures, 1);
    await assert.rejects(hosts.run("h", async () => "after"));
    assert.deepEqual(waits, [400]);
  });
});

describe("createGenreClassifier", () => {
  test("a song without a genre gets a stored, provisional classification the Library doesn't show", async () => {
    const db = await openTestDatabase();
    const id = addTrack(db, { title: "Night Drive", artist: "Aurora Lane" });
    const deezer = fakeDeezer(["Rock"]);
    const classifier = createGenreClassifier({ db, sources: [deezer.source], queues: queues() });
    const decision = await classifier.classify({
      copy: trackGenreCopy(id),
      recording: recordingOf("Night Drive"),
    });
    assert.equal(decision.outcome, "provisional");
    const key = genreRecordingKey(recordingOf("Night Drive"))!;
    const stored = genreClassification(db, key);
    assert.equal(stored?.outcome, "provisional");
    assert.deepEqual(stored?.genres, ["Rock"]);
    assert.deepEqual(
      stored?.evidence.map((used) => used.source),
      ["deezer"],
    );
    assert.equal(stored?.rules, VERSION);
    assert.equal(genreOf(db, id), null);
  });

  test("a cached answer at the same version isn't asked again, by a Library copy or a stream", async () => {
    let db = await openTestDatabase();
    const id = addTrack(db, { title: "Night Drive", artist: "Aurora Lane" });
    const deezer = fakeDeezer();
    await createGenreClassifier({ db, sources: [deezer.source], queues: queues() }).classify({
      copy: trackGenreCopy(id),
      recording: recordingOf("Night Drive"),
    });
    db = await reopenTestDatabase(db);
    const again = createGenreClassifier({ db, sources: [deezer.source], queues: queues() });
    await again.classify({ copy: trackGenreCopy(id), recording: recordingOf("Night Drive") });
    await again.classify({
      copy: videoGenreCopy("v1"),
      recording: { ...recordingOf("Night Drive (Official Video)"), album: null },
    });
    assert.deepEqual(deezer.asked, ["Night Drive"]);
  });

  test("a newer source version is asked again", async () => {
    const db = await openTestDatabase();
    const id = addTrack(db, { title: "Night Drive", artist: "Aurora Lane" });
    const deezer = fakeDeezer();
    await createGenreClassifier({ db, sources: [deezer.source], queues: queues() }).classify({
      copy: trackGenreCopy(id),
      recording: recordingOf("Night Drive"),
    });
    const newer = {
      ...deezer.source,
      source: { ...DEEZER_GENRE_SOURCE, version: "deezer/2" },
      ask: async (recording: GenreRecording, signal: AbortSignal, now: number) => ({
        ...(await deezer.source.ask(recording, signal, now)),
        version: "deezer/2",
      }),
    };
    await createGenreClassifier({ db, sources: [newer], queues: queues() }).classify({
      copy: trackGenreCopy(id),
      recording: recordingOf("Night Drive"),
    });
    assert.deepEqual(deezer.asked, ["Night Drive", "Night Drive"]);
  });

  test("a file tag wins: nothing is asked and the genre is never overwritten", async () => {
    const db = await openTestDatabase();
    const id = addTrack(db, { title: "Night Drive", artist: "Aurora Lane", genre: "Jazz" });
    const deezer = fakeDeezer(["Rock"]);
    const decision = await createGenreClassifier({
      db,
      sources: [deezer.source],
      queues: queues(),
    }).classify({ copy: trackGenreCopy(id), recording: recordingOf("Night Drive") });
    assert.equal(decision.reason, "fileTag");
    assert.deepEqual(deezer.asked, []);
    keepGenreClassification(
      db,
      genreRecordingKey(recordingOf("Night Drive"))!,
      [trackGenreCopy(id)],
      reliable(["Rock"]),
      VERSION,
      1,
    );
    assert.equal(genreOf(db, id), "Jazz");
  });

  test("a failed source leaves the classification incomplete, to be asked again", async () => {
    const db = await openTestDatabase();
    const id = addTrack(db, { title: "Night Drive", artist: "Aurora Lane" });
    const failed: string[] = [];
    const deezer = fakeDeezer(["Rock"], true);
    await createGenreClassifier({
      db,
      sources: [deezer.source],
      queues: queues(),
      failed: (source) => failed.push(source),
    }).classify({ copy: trackGenreCopy(id), recording: recordingOf("Night Drive") });
    const key = genreRecordingKey(recordingOf("Night Drive"))!;
    assert.notEqual(genreClassification(db, key)?.rules, VERSION);
    assert.deepEqual(genreAnswers(db, key), []);
    assert.deepEqual(failed, ["deezer"]);
  });
});

describe("keepGenreClassification", () => {
  test("only confirmed genres reach the Library copy and Stats' streams, and leave once unconfirmed", async () => {
    const db = await openTestDatabase();
    const id = addTrack(db, { title: "Night Drive", artist: "Aurora Lane" });
    const key = genreRecordingKey(recordingOf("Night Drive"))!;
    const copies = [trackGenreCopy(id), videoGenreCopy("v1")];
    const provisional = decideGenre({
      claims: [
        {
          source: "deezer",
          origin: "deezer-album",
          version: "1",
          rights: "terms",
          scope: "albumEdition",
          edition: "deezer:1",
          genres: ["Pop"],
        },
      ],
    });
    keepGenreClassification(db, key, copies, provisional, VERSION, 1);
    assert.equal(genreOf(db, id), null);
    assert.deepEqual(streamedSongGenres(db, ["v1"]), []);

    keepGenreClassification(db, key, copies, reliable(["Grunge", "Jazz"]), VERSION, 2);
    assert.equal(genreOf(db, id), "Grunge");
    assert.deepEqual(trackGenreTag(db, id, key), [], "a genre Wave wrote isn't a file tag");
    assert.deepEqual(streamedSongGenres(db, ["v1"]), [
      { id: "v1", genre: "Grunge", genres: ["Grunge", "Jazz"] },
    ]);

    assert.deepEqual(pendingGenreTracks(db, VERSION), []);
    // A reread file without a genre takes the written one off: the pass writes it again.
    db.run(sql`UPDATE tracks SET genre_id = NULL, genres = NULL WHERE id = ${id}`);
    assert.deepEqual(
      pendingGenreTracks(db, VERSION).map((pending) => pending.copy),
      [trackGenreCopy(id)],
    );
    keepGenreClassification(db, key, copies, reliable(["Grunge", "Jazz"]), VERSION, 3);
    assert.equal(genreOf(db, id), "Grunge");

    keepGenreClassification(db, key, copies, provisional, VERSION, 4);
    assert.equal(genreOf(db, id), null);
    assert.deepEqual(streamedSongGenres(db, ["v1"]), []);
  });
});

const countPlays = (db: TestDatabase, play: { trackId?: number; videoId?: string }, n: number) => {
  for (let at = 0; at < n; at++)
    db.insert(playEvents)
      .values({
        ...play,
        counted: true,
        startedAt: at + 1,
        listenedMs: 60_000,
        durationMs: 180_000,
        endReason: "completed",
      })
      .run();
};

/** Waits until [done] holds, letting the pass run. */
const until = async (done: () => boolean) => {
  for (let turn = 0; turn < 500 && !done(); turn++)
    await new Promise((resolve) => setImmediate(resolve));
  assert.ok(done(), "the pass didn't get there");
};

describe("startGenrePass", () => {
  test("fills the Library most played first, resumes after a restart, and asks nothing twice", async () => {
    let db = await openTestDatabase();
    const quiet = addTrack(db, { title: "Quiet Song", artist: "Aurora Lane" });
    const loved = addTrack(db, { title: "Loved Song", artist: "Aurora Lane" });
    addTrack(db, { title: "Tagged Song", artist: "Aurora Lane", genre: "Jazz" });
    countPlays(db, { trackId: loved }, 5);
    countPlays(db, { trackId: quiet }, 1);
    const deezer = fakeDeezer();
    const start = (database: TestDatabase, idle = () => true) =>
      startGenrePass({
        db: database,
        classifier: createGenreClassifier({
          db: database,
          sources: [deezer.source],
          queues: queues(),
        }),
        sources: SOURCES,
        streamedSongs: () => new Map(),
        enabled: () => true,
        idle,
        sleep: async () => {},
      });
    let pass = start(db);
    await until(() => deezer.asked.length >= 1);
    await pass.stop();
    assert.deepEqual(deezer.asked.slice(0, 1), ["Loved Song"]);

    db = await reopenTestDatabase(db);
    pass = start(db);
    await until(() => deezer.asked.length >= 2);
    await pass.stop();
    pass = start(db);
    pass.wake();
    for (let turn = 0; turn < 50; turn++) await new Promise((resolve) => setImmediate(resolve));
    await pass.stop();
    assert.deepEqual(deezer.asked, ["Loved Song", "Quiet Song"]);
  });

  test("the Library waits for idle; a counted stream goes at once", async () => {
    const db = await openTestDatabase();
    addTrack(db, { title: "Library Song", artist: "Aurora Lane" });
    const deezer = fakeDeezer();
    let idle = false;
    const songs = new Map<string, YtAlbumSong>([
      [
        "v1",
        {
          videoId: "v1",
          title: "Streamed Song",
          artists: ["Aurora Lane"],
          album: null,
          durationMs: 180_000,
          artworkUrl: null,
          explicit: false,
          albumId: null,
        },
      ],
    ]);
    const pass = startGenrePass({
      db,
      classifier: createGenreClassifier({ db, sources: [deezer.source], queues: queues() }),
      sources: SOURCES,
      streamedSongs: (ids) =>
        new Map(ids.flatMap((id) => (songs.has(id) ? [[id, songs.get(id)!]] : []))),
      enabled: () => true,
      idle: () => idle,
      sleep: async () => {
        await new Promise((resolve) => setImmediate(resolve));
      },
      idleCheckMs: 1,
    });
    for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(deezer.asked, []);
    countPlays(db, { videoId: "v1" }, 1);
    pass.wake(true);
    await until(() => deezer.asked.length === 1);
    assert.deepEqual(deezer.asked, ["Streamed Song"]);
    const key = genreRecordingKey({ ...recordingOf("Streamed Song"), album: null })!;
    assert.equal(genreClassification(db, key)?.outcome, "provisional");
    idle = true;
    await until(() => deezer.asked.length === 2);
    await pass.stop();
    assert.deepEqual(deezer.asked, ["Streamed Song", "Library Song"]);
  });

  test("reads only the songs of the streams it classifies next, and steps over one without a song", async () => {
    const db = await openTestDatabase();
    // A long history: the song of each stream is read only when its turn comes.
    for (let at = 0; at < 40; at++)
      countPlays(db, { videoId: `v${String(at).padStart(2, "0")}` }, 1);
    countPlays(db, { videoId: "lost" }, 9);
    countPlays(db, { videoId: "kept" }, 5);
    const deezer = fakeDeezer();
    const reads: number[] = [];
    const pass = startGenrePass({
      db,
      classifier: createGenreClassifier({ db, sources: [deezer.source], queues: queues() }),
      sources: SOURCES,
      streamedSongs: (ids) => {
        reads.push(ids.length);
        return new Map(
          ids.flatMap((id): [string, YtAlbumSong][] =>
            id === "lost"
              ? []
              : [
                  [
                    id,
                    {
                      videoId: id,
                      title: `Song ${id}`,
                      artists: ["Aurora Lane"],
                      album: null,
                      durationMs: 180_000,
                      artworkUrl: null,
                      explicit: false,
                      albumId: null,
                    },
                  ],
                ],
          ),
        );
      },
      enabled: () => true,
      idle: () => true,
      sleep: async () => {},
    });
    await until(() => deezer.asked.length === 41);
    await pass.stop();
    assert.equal(deezer.asked[0], "Song kept", "the most played stream with a song goes first");
    assert.ok(
      reads.every((count) => count <= 16),
      `read ${reads.join(", ")} songs at once`,
    );
  });
});

/** Deezer, faked: no track matches, and the artist has one Rock album. */
const reply = (url: string): unknown => {
  if (url.includes("/search/artist")) return { data: [{ id: 9, name: "Aurora Lane", nb_fan: 10 }] };
  if (url.includes("/search")) return { data: [] };
  if (url.includes("/artist/9/albums")) return { data: [{ id: 3 }] };
  if (url.includes("/album/3"))
    return { id: 3, genres: { data: [{ name: "Rock" }] }, release_date: "2020-01-01" };
  return null;
};
describe("deezerGenreSource", () => {
  test("asks Deezer for the matched album's genres, and the artist's when it has none", async () => {
    const urls: string[] = [];
    const fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      urls.push(url);
      return new Response(JSON.stringify(reply(url)), { status: 200 });
    }) as typeof globalThis.fetch;
    const answer = await deezerGenreSource(fetch).ask(
      recordingOf("Night Drive"),
      new AbortController().signal,
      5,
    );
    assert.deepEqual(answer, {
      source: "deezer",
      version: DEEZER_GENRE_SOURCE.version,
      checkedAt: 5,
      finding: { albumId: null, albumGenres: [], artistAlbumGenres: [["Rock"]] },
    });
    assert.ok(urls.every((url) => url.startsWith("https://api.deezer.com/")));
  });
});
