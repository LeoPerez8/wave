/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  APPLE_ARTIST_GENRE_SOURCE,
  DEEZER_GENRE_SOURCE,
  catalogueOf,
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
  appleArtistGenreSource,
  createGenreClassifier,
  createGenreHostQueues,
  deezerGenreSource,
  startGenrePass,
  type GenreSource,
} from "./genreClassifier.ts";
import {
  genreAnswers,
  genreClassification,
  keepGenreAnswer,
  keepGenreClassification,
  pendingGenreTracks,
  recordingOfCopy,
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
      source: { ...DEEZER_GENRE_SOURCE, version: "deezer/next" },
      ask: async (recording: GenreRecording, signal: AbortSignal, now: number) => ({
        ...(await deezer.source.ask(recording, signal, now)),
        version: "deezer/next",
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

  test("a copy kept under an older recording key moves to its new key with its answers and written genres", async () => {
    const db = await openTestDatabase();
    const id = addTrack(db, { title: "Night Drive", artist: "Aurora Lane" });
    const deezer = fakeDeezer(["Rock"]);
    // The key an older Core gave it: its first credited artist alone.
    const old = "night drive\u001fauroralane\u001f";
    keepGenreAnswer(
      db,
      old,
      await deezer.source.ask(recordingOf("Night Drive", "Aurora Lane & Duda"), undefined!, 1),
    );
    keepGenreClassification(db, old, [trackGenreCopy(id)], reliable(["Rock"]), "older rules", 1);
    assert.equal(genreOf(db, id), "Rock");
    deezer.asked.length = 0;
    const decision = await createGenreClassifier({
      db,
      sources: [deezer.source],
      queues: queues(),
    }).classify({
      copy: trackGenreCopy(id),
      recording: recordingOf("Night Drive", "Aurora Lane & Duda"),
    });
    const key = genreRecordingKey(recordingOf("Night Drive", "Aurora Lane & Duda"))!;
    assert.notEqual(key, old);
    assert.deepEqual(deezer.asked, []);
    assert.notEqual(decision.reason, "fileTag");
    assert.equal(recordingOfCopy(db, trackGenreCopy(id)), key);
    assert.equal(genreClassification(db, key)?.rules, VERSION);
    assert.equal(genreClassification(db, old), null);
    assert.deepEqual(genreAnswers(db, old), []);
    // Only a provisional decision now: the genre the older one wrote is taken off.
    assert.equal(genreOf(db, id), null);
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
  if (url.includes("/artist/9/top"))
    return { data: [{ title: "Night Drive" }, { title: "Glass City" }] };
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
      finding: {
        albumId: null,
        albumGenres: [],
        artistAlbumGenres: [["Rock"]],
        artistTitles: ["Night Drive", "Glass City"],
      },
    });
    assert.ok(urls.every((url) => url.startsWith("https://api.deezer.com/")));
  });

  test("asks nothing about the artist when the credit is an uploader's", async () => {
    const urls: string[] = [];
    const fetch = (async (input: string | URL | Request) => {
      urls.push(String(input));
      return new Response(JSON.stringify(reply(String(input))), { status: 200 });
    }) as typeof globalThis.fetch;
    const answer = await deezerGenreSource(fetch).ask(
      recordingOf("Night Drive", "Neon Mashups"),
      new AbortController().signal,
      5,
    );
    assert.equal(answer.source, "deezer");
    assert.ok(!urls.some((url) => url.includes("/artist")));
  });
});

/** Apple, faked: one artist named Aurora Lane, with two songs. */
const appleReply = (url: string): unknown => {
  if (url.includes("/search"))
    return {
      results: [
        { wrapperType: "artist", artistName: "Aurora Lane", artistId: 4, primaryGenreName: "Rock" },
      ],
    };
  if (url.includes("/lookup"))
    return {
      results: [
        { wrapperType: "artist", artistName: "Aurora Lane", artistId: 4 },
        { wrapperType: "track", kind: "song", trackName: "Night Drive" },
        { wrapperType: "track", kind: "song", trackName: "Glass City" },
      ],
    };
  return null;
};

const fakeApple = () => {
  const urls: string[] = [];
  const waits: number[] = [];
  const fetch = (async (input: string | URL | Request) => {
    urls.push(String(input));
    return new Response(JSON.stringify(appleReply(String(input))), { status: 200 });
  }) as typeof globalThis.fetch;
  const source = appleArtistGenreSource({
    fetch,
    now: () => 0,
    sleep: async (ms) => {
      waits.push(ms);
    },
  });
  return { source, urls, waits };
};

describe("appleArtistGenreSource", () => {
  test("reads the artist's genre and songs once per artist, spacing its two requests", async () => {
    const { source, urls, waits } = fakeApple();
    const signal = new AbortController().signal;
    const first = await source.ask(recordingOf("Night Drive"), signal, 5);
    assert.deepEqual(first, {
      source: "apple-artist",
      version: APPLE_ARTIST_GENRE_SOURCE.version,
      checkedAt: 5,
      finding: { artistId: 4, genre: "Rock", titles: ["Night Drive", "Glass City"] },
    });
    assert.equal(urls.length, 2);
    assert.ok(urls.every((url) => url.startsWith("https://itunes.apple.com/")));
    assert.equal(waits.length, 1);
    await source.ask(recordingOf("Glass City"), signal, 6);
    assert.equal(urls.length, 2);
    assert.equal(source.host, "itunes.apple.com");
  });

  test("asks nothing for an uploader's credit", async () => {
    const { source, urls } = fakeApple();
    const answer = await source.ask(
      recordingOf("Night Drive (Lyrics) - Aurora Lane", "Pixel Fan"),
      new AbortController().signal,
      5,
    );
    assert.deepEqual(answer.finding, { artistId: null, genre: null, titles: [] });
    assert.deepEqual(urls, []);
  });
});

/** A source that answers [finding] from Apple's artist for every recording. */
const appleSource = (genre: string, titles: readonly string[]): GenreSource => ({
  source: APPLE_ARTIST_GENRE_SOURCE,
  host: "apple.test",
  ask: async (_recording, _signal, now) => ({
    source: "apple-artist",
    version: APPLE_ARTIST_GENRE_SOURCE.version,
    checkedAt: now,
    finding: { artistId: 4, genre, titles: [...titles] },
  }),
});

describe("genre hints from the Library", () => {
  test("the listener's songs by the credit tell a homonym", async () => {
    const db = await openTestDatabase();
    addTrack(db, { title: "Glass City", artist: "Aurora Lane", genre: "Pop" });
    const id = addTrack(db, { title: "Night Drive", artist: "Aurora Lane" });
    const classify = (titles: readonly string[]) =>
      createGenreClassifier({
        db,
        sources: [appleSource("Rock", titles)],
        queues: queues(),
      }).classify({ copy: trackGenreCopy(id), recording: recordingOf("Night Drive") });
    assert.equal((await classify(["Something Else"])).outcome, "unknown");
    const db2 = await openTestDatabase();
    addTrack(db2, { title: "Glass City", artist: "Aurora Lane", genre: "Pop" });
    const id2 = addTrack(db2, { title: "Night Drive", artist: "Aurora Lane" });
    const hinted = await createGenreClassifier({
      db: db2,
      sources: [appleSource("Rock", ["Glass City"])],
      queues: queues(),
    }).classify({ copy: trackGenreCopy(id2), recording: recordingOf("Night Drive") });
    assert.equal(hinted.reason, "artistOnly");
    assert.deepEqual(hinted.genres, ["Rock"]);
    assert.equal(genreOf(db2, id2), null);
  });

  test("another song by the artist filed as Brazilian funk is the funk rule's second signal", async () => {
    const db = await openTestDatabase();
    addTrack(db, { title: "Baile Novo", artist: "Faísca", genre: "Funk Carioca" });
    const id = addTrack(db, { title: "Na Pista", artist: "Faísca" });
    const decision = await createGenreClassifier({
      db,
      sources: [fakeDeezer(["Soul & Funk"]).source],
      queues: queues(),
    }).classify({ copy: trackGenreCopy(id), recording: recordingOf("Na Pista", "Faísca") });
    assert.deepEqual(decision.genres, [catalogueOf("en").discover.brazilianFunk]);
  });

  test("a derived work takes the genre of the Library song its title names", async () => {
    const db = await openTestDatabase();
    addTrack(db, { title: "Night Drive", artist: "Aurora Lane", genre: "Synthwave" });
    const id = addTrack(db, { title: "Night Drive (Karaoke) - Aurora Lane", artist: "Pixel Fan" });
    const decision = await createGenreClassifier({
      db,
      sources: [fakeDeezer([], false).source],
      queues: queues(),
    }).classify({
      copy: trackGenreCopy(id),
      recording: recordingOf("Night Drive (Karaoke) - Aurora Lane", "Pixel Fan"),
    });
    assert.equal(decision.outcome, "provisional");
    assert.deepEqual(decision.genres, ["Synthwave"]);
    assert.equal(genreOf(db, id), null);
  });
});
