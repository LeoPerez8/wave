/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  APPLE_ARTIST_GENRE_SOURCE,
  DEEZER_GENRE_SOURCE,
  NOISE_FAMILY,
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
  GenreHostRefused,
  appleArtistGenreSource,
  createGenreClassifier,
  createGenreHostQueues,
  deezerGenreSource,
  deviceGenreSources,
  genreBatch,
  startGenrePass,
  type GenreCopy,
  type GenreHostQueues,
  type GenreRequest,
  type GenreSource,
} from "./genreClassifier.ts";
import {
  genreAnswers,
  genreClassification,
  keepGenreAnswer,
  keepGenreClassification,
  keepTaggedTrackDecision,
  pendingGenreCopies,
  pendingGenreTracks,
  recordingOfCopy,
  trackGenreCopy,
  trackGenreDecision,
  trackGenreTag,
  videoGenreCopy,
} from "./db/genreClassifications.ts";
import { genreCopies, playEvents } from "./db/schema.ts";
import { linkFileSongs } from "./db/songs.ts";
import { streamedSongGenres } from "./db/streamedGenres.ts";
import {
  addTrack,
  migrateTestDatabase,
  openTestDatabase,
  reopenTestDatabase,
  traceQueries,
  traceQueriesAsync,
  type TestDatabase,
} from "./db/testDatabase.ts";
import { deleteTracksById, selectPlayableSongIds } from "./db/tracks.ts";

const SOURCES = [DEEZER_GENRE_SOURCE];
const VERSION = genreClassificationVersion(SOURCES);

/** A Deezer source that answers [genres] for every album and counts what it was asked. */
const fakeDeezer = (genres: readonly string[] = ["Rock"], fail = false) => {
  const asked: string[] = [];
  const source: GenreSource = {
    source: DEEZER_GENRE_SOURCE,
    host: "deezer.test",
    ask: async (recording, _request, now): Promise<GenreSourceAnswer> => {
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

/** [source]'s answer for [recording], asked in its host's turn of [hosts]. */
const askThrough = (
  hosts: GenreHostQueues,
  source: GenreSource,
  recording: GenreRecording,
  at: number,
) => hosts.run(source.host, (request) => source.ask(recording, request, at));

const genreOf = (db: TestDatabase, trackId: number) =>
  db.get<{ genre: string | null }>(
    sql`SELECT g.name AS genre FROM tracks t LEFT JOIN genres g ON g.id = t.genre_id WHERE t.id = ${trackId}`,
  )!.genre;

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

  test("a request past its timeout fails, and every request to one host is spaced", async () => {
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
    const hanging = hosts.run("h", (request) => request(() => new Promise<never>(() => {})));
    controller.abort(new Error("timed out"));
    await assert.rejects(hanging, /timed out/);
    assert.equal(hosts.state("h").failures, 1);
    await assert.rejects(hosts.run("h", (request) => request(async () => "after")));
    assert.deepEqual(waits, [400]);
  });

  test("three requests in one lookup wait the host's gap between each", async () => {
    let now = 0;
    const waits: number[] = [];
    const hosts = createGenreHostQueues({
      now: () => now,
      sleep: async (ms) => {
        waits.push(ms);
        now += ms;
      },
      gapMs: { h: 400 },
    });
    await hosts.run("h", async (request) => {
      for (let at = 0; at < 3; at++) await request(async () => at);
    });
    assert.deepEqual(waits, [400, 400]);
  });

  test("waiting for the host's gap or a free turn never runs down a request's timer", async () => {
    // Every timer started so far runs out whenever the device waits: a gap or a busy phone.
    const timers: AbortController[] = [];
    const expire = () => {
      for (const timer of timers) timer.abort(new Error("timed out"));
    };
    const hosts = createGenreHostQueues({
      sleep: async () => expire(),
      timeout: () => {
        const timer = new AbortController();
        timers.push(timer);
        return timer.signal;
      },
      gapMs: { "deezer.test": 400 },
    });
    const db = await openTestDatabase();
    const id = addTrack(db, { title: "Night Drive", artist: "Aurora Lane" });
    const failed: string[] = [];
    const twoRequests: GenreSource = {
      ...fakeDeezer().source,
      ask: async (recording, request, at) => {
        await request(async () => "search");
        await request(async () => "album");
        return fakeDeezer(["Rock"]).source.ask(recording, request, at);
      },
    };
    const decision = await createGenreClassifier({
      db,
      sources: [twoRequests],
      queues: hosts,
      turn: async () => expire(),
      failed: (source) => failed.push(source),
    }).classify({ copy: trackGenreCopy(id), recording: recordingOf("Night Drive") });
    assert.deepEqual(failed, []);
    assert.deepEqual(decision.genres, ["Rock"]);
    assert.equal(hosts.state("deezer.test").failures, 0);
  });
});

test("a tagged save reads the current tag once and distinguishes a cleared tag from deletion", async () => {
  const db = await openTestDatabase();
  const id = addTrack(db, { title: "Night Drive", artist: "Aurora Lane", genre: "Rock" });
  const decision = {
    recording: genreRecordingKey(recordingOf("Night Drive"))!,
    rules: VERSION,
    beside: null,
    offer: "Grunge",
  };
  const save = () => keepTaggedTrackDecision(db, id, decision);
  const { result, queries } = traceQueries(db, save);
  assert.equal(result, true);
  assert.equal(trackGenreDecision(db, id)?.own, "Rock");
  assert.equal(save(), false);
  const tags = JSON.stringify(["Rock", "Metal"]);
  db.run(sql`UPDATE tracks SET genres = ${tags} WHERE id = ${id}`);
  assert.equal(save(), true);
  assert.equal(trackGenreDecision(db, id)?.own, tags);
  db.run(sql`UPDATE tracks SET genre_id = NULL, genres = NULL WHERE id = ${id}`);
  assert.equal(save(), true);
  assert.equal(trackGenreDecision(db, id)?.own, null);
  deleteTracksById(db, [id]);
  assert.equal(save(), false);
  assert.equal(trackGenreDecision(db, id), null);
  assert.equal(queries.filter(({ sql }) => /\bfrom\s+"?tracks\b/i.test(sql)).length, 1);
});

describe("createGenreClassifier", () => {
  test("paused hosts leave each copy incomplete and retry only new names on reopening", async () => {
    const db = await openTestDatabase();
    let now = 100;
    const hosts = createGenreHostQueues({ now: () => now, sleep: async () => {} });
    const asked: string[] = [];
    const sources = deviceGenreSources({ fetch: () => assert.fail() }).map(
      ({ source, host }): GenreSource => ({
        source,
        host,
        ask: async ({ title }) => {
          asked.push(`${source.source} ${title}`);
          throw new Error("offline");
        },
      }),
    );
    const classifier = createGenreClassifier({ db, sources, queues: hosts, now: () => now });
    const stream = (title: string) => ({
      copy: videoGenreCopy(title),
      recording: recordingOf(title, `Band ${title}`),
    });
    for (const title of ["First", "Second", "Third"]) await classifier.classify(stream(title));
    const reopens = hosts.reopensAt()!;
    assert.ok(reopens > now);
    asked.length = 0;
    const id = addTrack(db, { title: "Tagged", artist: "Aurora Lane", genre: "Pop" });
    const tagged = { copy: trackGenreCopy(id), recording: recordingOf("Tagged") };
    const next = stream("Next");
    const batch = genreBatch(db);
    await classifier.classify(tagged, batch);
    const { queries } = await traceQueriesAsync(db, () => classifier.classify(next, batch));
    assert.equal(
      queries.filter(
        ({ sql }) =>
          /\bfrom\s+"?genre_source_answers\b/i.test(sql) && /\brecording"?\s*=/i.test(sql),
      ).length,
      4,
    );
    assert.deepEqual(asked, []);
    assert.deepEqual([...batch.incomplete], [tagged.copy, next.copy]);
    assert.equal(trackGenreDecision(db, id)?.rules, "incomplete");
    const stored = genreClassification(db, genreRecordingKey(next.recording)!);
    assert.equal(stored?.rules, "incomplete");
    assert.equal(stored?.decidedAt, now);

    now = reopens;
    await classifier.classify(stream("First"));
    assert.deepEqual(asked, []);
    await classifier.classify(tagged);
    await classifier.classify(next);
    // One failure pauses a reopened host again, so each is tried once.
    assert.deepEqual(asked, ["deezer Tagged", "apple Next"]);
    await classifier.classify(stream("Another"));
    assert.ok(hosts.reopensAt()! > now);
    assert.deepEqual(genreClassification(db, genreRecordingKey(next.recording)!), stored);
  });

  for (const offline of [false, true]) {
    test(
      "reads answers once before and once after " + (offline ? "a failure" : "a reply"),
      async () => {
        const db = await openTestDatabase();
        const recording = recordingOf("Night Drive");
        const key = genreRecordingKey(recording)!;
        const copy = videoGenreCopy("night");
        const batch = genreBatch(db);
        const deezer = fakeDeezer(["Rock"], offline);
        const classifier = createGenreClassifier({
          db,
          sources: [deezer.source],
          queues: queues(),
          // Another lookup supplied evidence while this one was offline.
          failed: () =>
            keepGenreAnswer(db, key, {
              source: "deezer",
              version: DEEZER_GENRE_SOURCE.version,
              checkedAt: 1,
              finding: { albumId: 1, albumGenres: ["Jazz"], artistAlbumGenres: [] },
            }),
        });
        const { result, queries } = await traceQueriesAsync(db, () =>
          classifier.classify({ copy, recording }, batch),
        );
        assert.deepEqual(deezer.asked, ["Night Drive"]);
        assert.equal(result.outcome, "provisional");
        const stored = genreClassification(db, key);
        assert.deepEqual(stored?.genres, [offline ? "Jazz" : "Rock"]);
        assert.equal(batch.incomplete.has(copy), offline);
        assert.equal(stored?.rules === VERSION, !offline);
        assert.deepEqual([...batch.edited], [copy]);
        const reads = queries.filter(
          ({ sql }) =>
            /\bfrom\s+"?genre_source_answers\b/i.test(sql) && /\brecording"?\s*=/i.test(sql),
        );
        assert.equal(reads.length, 2);
      },
    );
  }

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
      ask: async (recording: GenreRecording, request: GenreRequest, now: number) => ({
        ...(await deezer.source.ask(recording, request, now)),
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

  test("sleep noise is filed under Noise with nothing asked, in place of an earlier answer's genre", async () => {
    const db = await openTestDatabase();
    const copyOf = (title: string, artist: string, genre?: string) => {
      const id = addTrack(db, { title, artist, ...(genre === undefined ? {} : { genre }) });
      return { id, copy: trackGenreCopy(id), recording: recordingOf(title, artist) };
    };
    const deezer = fakeDeezer(["Pop"]);
    const classifier = createGenreClassifier({ db, sources: [deezer.source], queues: queues() });
    const noise = copyOf("Deep Brown Noise", "Sleepy Harbour");
    // The rules before filed it as a catalogue's ambient music.
    keepGenreClassification(
      db,
      genreRecordingKey(noise.recording)!,
      [noise.copy],
      reliable(["Ambiente"]),
      "older",
      1,
    );
    assert.equal(genreOf(db, noise.id), "Ambiente");
    await classifier.classify(noise);
    assert.equal(genreOf(db, noise.id), NOISE_FAMILY.name);
    const tagged = copyOf("Soft Pink Noise", "Sleepy Harbour", "Ambient");
    await classifier.classify(tagged);
    assert.equal(genreOf(db, tagged.id), "Ambient");
    assert.deepEqual(deezer.asked, []);
    const song = copyOf("White Noise", "Aurora Lane");
    await classifier.classify(song);
    assert.deepEqual(deezer.asked, ["White Noise"]);
    // Home's Magic Queue draws no noise.
    assert.deepEqual(selectPlayableSongIds(db), [tagged.id, song.id]);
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
  test("an update forgets the copies of deleted songs only, and touches no genre", async () => {
    const db = await openTestDatabase({ through: "0095_recognized_songs" });
    const written = addTrack(db, { title: "Night Drive", artist: "Aurora Lane" });
    const tagged = addTrack(db, { title: "Tagged Song", artist: "Aurora Lane", genre: "Jazz" });
    const copies = [written, 9_999].map(trackGenreCopy).concat(videoGenreCopy("v1"));
    // As that version kept them: a genre written on the song without a tag.
    db.run(sql`INSERT INTO genre_classifications
        (recording, rules, outcome, reason, genres, evidence, shown, decided_at)
      VALUES ('night', ${VERSION}, 'confirmed', 'reliableSource', '["Rock"]', '[]', '["Rock"]', 1)`);
    db.run(sql`INSERT INTO genres (key, name, sort) VALUES ('rock', 'Rock', 'rock')`);
    db.run(sql`UPDATE tracks SET genre_id = (SELECT id FROM genres WHERE key = 'rock')
      WHERE id = ${written}`);
    for (const copy of copies) db.insert(genreCopies).values({ copy, recording: "night" }).run();
    db.insert(genreCopies)
      .values({ copy: trackGenreCopy(tagged), recording: "tagged" })
      .run();
    await migrateTestDatabase(db);
    assert.deepEqual(
      copies.map((copy) => recordingOfCopy(db, copy)),
      ["night", null, "night"],
    );
    assert.equal(recordingOfCopy(db, trackGenreCopy(tagged)), "tagged");
    assert.deepEqual([genreOf(db, written), genreOf(db, tagged)], ["Rock", "Jazz"]);
    assert.deepEqual(genreClassification(db, "night")?.shown, ["Rock"]);
  });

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
      pendingGenreTracks(db, VERSION).map(({ trackId }) => trackId),
      [id],
    );
    keepGenreClassification(db, key, copies, reliable(["Grunge", "Jazz"]), VERSION, 3);
    assert.equal(genreOf(db, id), "Grunge");

    keepGenreClassification(db, key, copies, provisional, VERSION, 4);
    assert.equal(genreOf(db, id), null);
    assert.deepEqual(streamedSongGenres(db, ["v1"]), []);
  });
});

const countPlays = (db: TestDatabase, play: { trackId?: number; videoId?: string }, n: number) => {
  // As the scan that saved the file linked it to its song.
  if (play.trackId !== undefined) linkFileSongs(db, [play.trackId]);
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

  /** A pass over [db]'s Library that is always idle; gives what failed too. */
  const idlePass = (
    db: TestDatabase,
    source: GenreSource,
    classify?: (copy: GenreCopy) => void,
  ) => {
    const failed: unknown[] = [];
    const classifier = createGenreClassifier({ db, sources: [source], queues: queues() });
    const pass = startGenrePass({
      db,
      classifier: {
        classify: async (copy, batch) => {
          classify?.(copy);
          return classifier.classify(copy, batch);
        },
      },
      sources: SOURCES,
      streamedSongs: () => new Map(),
      enabled: () => true,
      idle: () => true,
      sleep: async () => {},
      failed: (cause) => failed.push(cause),
    });
    return { pass, failed };
  };

  const settle = async () => {
    for (let turn = 0; turn < 100; turn++) await new Promise((resolve) => setImmediate(resolve));
  };

  test("a song deleted and back again is classified, and so are the ones after it", async () => {
    const db = await openTestDatabase();
    const first = addTrack(db, { title: "Song A", artist: "Aurora Lane" });
    const deezer = fakeDeezer();
    let run = idlePass(db, deezer.source);
    await settle();
    await run.pass.stop();
    deleteTracksById(db, [first]);
    assert.equal(recordingOfCopy(db, trackGenreCopy(first)), null);
    // As an older Wave left it: the recording still linked to the Track that is gone.
    const key = genreRecordingKey(recordingOf("Song A"))!;
    db.insert(genreCopies)
      .values({ copy: trackGenreCopy(first), recording: key })
      .run();
    const back = ["Song A", "Song B", "Song C"].map((title) =>
      addTrack(db, { title, artist: "Aurora Lane" }),
    );
    run = idlePass(db, deezer.source);
    await settle();
    await run.pass.stop();
    assert.deepEqual(run.failed, []);
    assert.deepEqual(deezer.asked, ["Song A", "Song B", "Song C"]);
    for (const id of back) assert.notEqual(recordingOfCopy(db, trackGenreCopy(id)), null);
    assert.equal(recordingOfCopy(db, trackGenreCopy(first)), null);
  });

  test("a song that fails is tried once a wake, and the ones after it go on", async () => {
    const db = await openTestDatabase();
    const bad = addTrack(db, { title: "Bad Song", artist: "Aurora Lane" });
    countPlays(db, { trackId: bad }, 5);
    addTrack(db, { title: "Song B", artist: "Aurora Lane" });
    addTrack(db, { title: "Song C", artist: "Aurora Lane" });
    const deezer = fakeDeezer();
    const { pass, failed } = idlePass(db, deezer.source, ({ copy }) => {
      if (copy === trackGenreCopy(bad)) throw new Error("bad song");
    });
    await settle();
    assert.deepEqual(deezer.asked, ["Song B", "Song C"]);
    assert.equal(failed.length, 1);
    pass.wake();
    await settle();
    await pass.stop();
    assert.equal(failed.length, 2);
    assert.deepEqual(deezer.asked, ["Song B", "Song C"]);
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
    const answer = await askThrough(
      queues(),
      deezerGenreSource(fetch),
      recordingOf("Night Drive"),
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
        artist: null,
      },
    });
    assert.ok(urls.every((url) => url.startsWith("https://api.deezer.com/")));
  });

  test("searches a title in two scripts by its Latin spelling once the first search misses", async () => {
    const searches: (string | null)[] = [];
    const fetch = (async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (!url.pathname.startsWith("/search")) return Response.json(reply(url.href));
      searches.push(url.searchParams.get("q"));
      const hit = {
        id: 1,
        title: "Glass City",
        duration: recordingOf("").durationMs / 1000,
        artist: { name: "Aurora Lane" },
        album: { id: 3, title: "Neon Roads" },
      };
      return Response.json({ data: searches.length === 1 ? [] : [hit] });
    }) as typeof globalThis.fetch;
    const answer = await askThrough(
      queues(),
      deezerGenreSource(fetch),
      recordingOf("ガラスの街 - Glass City"),
      5,
    );
    assert.deepEqual(searches, ["Aurora Lane ガラスの街 - Glass City", "Aurora Lane Glass City"]);
    assert.equal(answer.source === "deezer" && answer.finding.albumId, 3);
  });

  test("asks nothing about the artist when the credit is an uploader's", async () => {
    const urls: string[] = [];
    const fetch = (async (input: string | URL | Request) => {
      urls.push(String(input));
      return new Response(JSON.stringify(reply(String(input))), { status: 200 });
    }) as typeof globalThis.fetch;
    const answer = await askThrough(
      queues(),
      deezerGenreSource(fetch),
      recordingOf("Night Drive", "Neon Mashups"),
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
  const source = appleArtistGenreSource(fetch);
  const hosts = createGenreHostQueues({
    now: () => 0,
    sleep: async (ms) => {
      waits.push(ms);
    },
  });
  const ask = (recording: GenreRecording, at: number) => askThrough(hosts, source, recording, at);
  return { source, ask, urls, waits };
};

describe("appleArtistGenreSource", () => {
  test("reads the artist's genre and songs once per artist, spacing its two requests", async () => {
    const { source, ask, urls, waits } = fakeApple();
    const first = await ask(recordingOf("Night Drive"), 5);
    assert.deepEqual(first, {
      source: "apple-artist",
      version: APPLE_ARTIST_GENRE_SOURCE.version,
      checkedAt: 5,
      finding: { artistId: 4, genre: "Rock", titles: ["Night Drive", "Glass City"] },
    });
    assert.equal(urls.length, 2);
    assert.ok(urls.every((url) => url.startsWith("https://itunes.apple.com/")));
    assert.equal(waits.length, 1);
    await ask(recordingOf("Glass City"), 6);
    assert.equal(urls.length, 2);
    assert.equal(source.host, "itunes.apple.com");
  });

  test("asks nothing for an uploader's credit", async () => {
    const { ask, urls } = fakeApple();
    const answer = await ask(recordingOf("Night Drive (Lyrics) - Aurora Lane", "Pixel Fan"), 5);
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

describe("the pass's hosts, streams and batches", () => {
  test("every Deezer request of one lookup waits the host's gap", async () => {
    let now = 0;
    const waits: number[] = [];
    const fetch = (async (input: string | URL | Request) =>
      new Response(JSON.stringify(reply(String(input))), {
        status: 200,
      })) as typeof globalThis.fetch;
    const hosts = createGenreHostQueues({
      now: () => now,
      sleep: async (ms) => {
        waits.push(ms);
        now += ms;
      },
      gapMs: { "api.deezer.com": 400 },
    });
    await askThrough(hosts, deezerGenreSource(fetch), recordingOf("Night Drive"), 1);
    // Track search, artist search, albums, one album, top songs: four gaps between five requests.
    assert.deepEqual(waits, [400, 400, 400, 400]);
  });

  test("a paused host is skipped while the others go on, and asked again once it reopens", async () => {
    let now = 0;
    const db = await openTestDatabase();
    addTrack(db, { title: "First Song", artist: "Aurora Lane" });
    addTrack(db, { title: "Second Song", artist: "Aurora Lane" });
    const deezer = fakeDeezer(["Rock"]);
    const appleAsked: string[] = [];
    let appleDown = true;
    const apple: GenreSource = {
      source: { source: "apple", version: "apple/1" },
      host: "apple.test",
      ask: async (recording, _request, at) => {
        appleAsked.push(recording.title);
        if (appleDown) throw new GenreHostRefused("apple.test", 429);
        return {
          source: "apple",
          version: "apple/1",
          checkedAt: at,
          finding: { trackIds: [], genreNames: [] },
        };
      },
    };
    const sources = [deezer.source, apple];
    const hosts = createGenreHostQueues({
      now: () => now,
      sleep: async () => {},
      gapMs: { "deezer.test": 0, "apple.test": 0 },
    });
    let resting: (() => void) | null = null;
    const pass = startGenrePass({
      db,
      classifier: createGenreClassifier({ db, sources, queues: hosts, now: () => now }),
      sources: sources.map((source) => source.source),
      streamedSongs: () => new Map(),
      enabled: () => true,
      idle: () => true,
      reopensAt: hosts.reopensAt,
      now: () => now,
      sleep: (ms) =>
        ms === 0
          ? Promise.resolve()
          : new Promise((resolve) => {
              resting = () => resolve();
            }),
    });
    await until(() => deezer.asked.length === 2 && resting !== null);
    assert.deepEqual(appleAsked.length, 1, "a refusal pauses Apple; Deezer goes on");
    pass.wake();
    for (let turn = 0; turn < 30; turn++) await new Promise((resolve) => setImmediate(resolve));
    assert.equal(appleAsked.length, 1, "a wake within the pause asks Apple nothing");
    appleDown = false;
    now = hosts.reopensAt()!;
    (resting as (() => void) | null)?.();
    await until(() => appleAsked.length === 3);
    await pass.stop();
    assert.deepEqual(deezer.asked.length, 2, "Deezer's cached answers aren't asked again");
  });

  test("a counted stream in use classifies that stream alone; the backlog waits for idle", async () => {
    const db = await openTestDatabase();
    countPlays(db, { videoId: "old" }, 5);
    db.insert(playEvents)
      .values({
        videoId: "new",
        counted: true,
        startedAt: 100,
        listenedMs: 60_000,
        durationMs: 180_000,
        endReason: "completed",
      })
      .run();
    const deezer = fakeDeezer();
    const song = (videoId: string): YtAlbumSong => ({
      videoId,
      title: `Song ${videoId}`,
      artists: ["Aurora Lane"],
      album: null,
      durationMs: 180_000,
      artworkUrl: null,
      explicit: false,
      albumId: null,
    });
    const pass = startGenrePass({
      db,
      classifier: createGenreClassifier({ db, sources: [deezer.source], queues: queues() }),
      sources: SOURCES,
      streamedSongs: (ids) => new Map(ids.map((id) => [id, song(id)])),
      enabled: () => true,
      idle: () => false,
      sleep: async () => {
        await new Promise((resolve) => setImmediate(resolve));
      },
      idleCheckMs: 1,
    });
    pass.wake(true);
    await until(() => deezer.asked.length === 1);
    for (let turn = 0; turn < 30; turn++) await new Promise((resolve) => setImmediate(resolve));
    await pass.stop();
    assert.deepEqual(deezer.asked, ["Song new"]);
  });

  test("the Library's pending songs are ordered most played first, and read without those gone", async () => {
    const db = await openTestDatabase();
    const ids = ["A", "B", "C", "D"].map((title) => addTrack(db, { title, artist: "Aurora Lane" }));
    countPlays(db, { trackId: ids[2]! }, 3);
    countPlays(db, { trackId: ids[1]! }, 1);
    const order = pendingGenreTracks(db, VERSION).map(({ trackId }) => trackId);
    assert.deepEqual(order, [ids[2], ids[1], ids[0], ids[3]]);
    deleteTracksById(db, [ids[1]!]);
    keepTaggedTrackDecision(db, ids[0]!, { recording: "a", rules: VERSION, beside: null });
    assert.deepEqual(
      pendingGenreCopies(db, VERSION, order).map(({ recording }) => recording.title),
      ["C", "D"],
    );
  });

  test("a batch tells once which Library songs and streams its classifications changed", async () => {
    const db = await openTestDatabase();
    const first = addTrack(db, { title: "First Song", artist: "Aurora Lane" });
    const second = addTrack(db, { title: "Second Song", artist: "Aurora Lane" });
    const edits: { trackIds: readonly number[]; videoIds: readonly string[] }[] = [];
    const pass = startGenrePass({
      db,
      classifier: createGenreClassifier({ db, sources: [fakeDeezer().source], queues: queues() }),
      sources: SOURCES,
      streamedSongs: () => new Map(),
      enabled: () => true,
      idle: () => true,
      sleep: async () => {},
      edited: (edited) => edits.push(edited),
    });
    await until(() => edits.length === 1);
    await pass.stop();
    assert.deepEqual(
      edits.map((edited) => [[...edited.trackIds].toSorted(), edited.videoIds]),
      [[[first, second].toSorted(), []]],
    );
  });

  test("the listener's own genre wins, and nothing is asked", async () => {
    const db = await openTestDatabase();
    const id = addTrack(db, { title: "Night Drive", artist: "Aurora Lane" });
    const deezer = fakeDeezer(["Rock"]);
    const decision = await createGenreClassifier({
      db,
      sources: [deezer.source],
      queues: queues(),
      listenerGenre: (copy) => (copy === trackGenreCopy(id) ? "Jazz" : null),
    }).classify({ copy: trackGenreCopy(id), recording: recordingOf("Night Drive") });
    assert.equal(decision.reason, "manualPrimary");
    assert.deepEqual(deezer.asked, []);
  });

  test("a batch reads the Library's artists once", async () => {
    const db = await openTestDatabase();
    addTrack(db, { title: "Night Drive", artist: "Aurora Lane" });
    const batch = genreBatch(db);
    const before = batch.libraryArtists();
    addTrack(db, { title: "Glass City", artist: "Pixel Fan" });
    assert.equal(batch.libraryArtists(), before);
    assert.ok(genreBatch(db).libraryArtists().includes("Pixel Fan"));
  });
});
