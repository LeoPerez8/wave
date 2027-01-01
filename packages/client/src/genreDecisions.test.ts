/// <reference types="node" />
/** #2812: a song's genre decided from every source, and the genre it has beside its own. */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  APPLE_GENRE_SOURCE,
  DEEZER_GENRE_SOURCE,
  GENRE_HOST_PAUSE_MS,
  WIKIDATA_GENRE_SOURCE,
  genreClassificationVersion,
  genreRecordingKey,
  isNoiseRecording,
  type GenreRecording,
  type GenreSourceAnswer,
} from "@wave/core";
import { sql } from "drizzle-orm";
import {
  genreClassification,
  keepGenreAnswer,
  keepGenreArtistAnswer,
  pendingGenreTracks,
  recordingOfCopy,
  trackGenreCopy,
  trackGenreDecision,
  videoGenreCopy,
} from "./db/genreClassifications.ts";
import { planSongs, selectUnpushed } from "./db/syncRows.ts";
import { addTrack, openTestDatabase, type TestDatabase } from "./db/testDatabase.ts";
import { deleteTracksById, selectLibraryHealthSongs } from "./db/tracks.ts";
import {
  confirmedTrackGenre,
  createGenreClassifier,
  createGenreHostQueues,
  startGenrePass,
  type GenreHostQueues,
  type GenreSource,
  type GenresEdited,
} from "./genreClassifier.ts";

const ARTIST = { id: 5, name: "Aurora Lane" };

const recordingOf = (title: string, credit = ARTIST.name): GenreRecording => ({
  title,
  credit,
  album: `${title} (single)`,
  durationMs: 180_000,
});

const deezerAnswer = (
  albumGenres: readonly string[],
  { version = DEEZER_GENRE_SOURCE.version, artist = ARTIST as typeof ARTIST | null } = {},
): GenreSourceAnswer => ({
  source: "deezer",
  version,
  checkedAt: 1,
  finding: { albumId: 1, albumGenres, artistAlbumGenres: [], artist },
});
const appleAnswer = (genreNames: readonly string[]): GenreSourceAnswer => ({
  source: "apple",
  version: APPLE_GENRE_SOURCE.version,
  checkedAt: 1,
  finding: { trackIds: genreNames.length === 0 ? [] : [1], genreNames },
});
const wikidataAnswer = (
  genres: readonly string[],
  songs: Readonly<Record<string, readonly string[]>> = {},
): GenreSourceAnswer => ({
  source: "wikidata",
  version: WIKIDATA_GENRE_SOURCE.version,
  checkedAt: 1,
  finding: {
    known: true,
    genres,
    songs: Object.entries(songs).map(([title, stated]) => ({
      titles: [title],
      genres: stated,
      performers: 1,
    })),
  },
});

/** Sources that give [answers], each lookup named in `asked`. */
const sourcesOf = (answers: {
  deezer?: GenreSourceAnswer;
  wikidata?: GenreSourceAnswer;
  apple?: GenreSourceAnswer;
}) => {
  const asked: string[] = [];
  const of = (
    source: GenreSource["source"],
    answer: GenreSourceAnswer = appleAnswer([]),
  ): GenreSource => ({
    source,
    host: `${source.source}.test`,
    ask: async (recording) => {
      asked.push(`${source.source} ${recording.title}`);
      return answer;
    },
  });
  const sources = [
    of(DEEZER_GENRE_SOURCE, answers.deezer ?? deezerAnswer([])),
    of(WIKIDATA_GENRE_SOURCE, answers.wikidata ?? wikidataAnswer([])),
    of(APPLE_GENRE_SOURCE, answers.apple),
  ];
  return { sources, asked };
};

const classify = (
  db: TestDatabase,
  sources: readonly GenreSource[],
  id: number,
  recording: GenreRecording,
  year: number | null = null,
) =>
  createGenreClassifier({
    db,
    sources,
    queues: createGenreHostQueues({ sleep: async () => {} }),
  }).classify({ copy: trackGenreCopy(id), recording, year });

const genreOf = (db: TestDatabase, id: number) =>
  db.get<{ genre: string | null }>(
    sql`SELECT g.name AS genre FROM tracks t LEFT JOIN genres g ON g.id = t.genre_id WHERE t.id = ${id}`,
  )!.genre;

const besideOf = (db: TestDatabase, id: number) => {
  const row = trackGenreDecision(db, id);
  return row === null ? null : [row.genre, row.confirmed];
};

const pathOf = (db: TestDatabase, id: number) =>
  db.get<{ path: string }>(sql`SELECT path FROM tracks WHERE id = ${id}`)!.path;

/** The genre the song's row would go up to the account with. */
const syncedGenres = (db: TestDatabase) => {
  db.run(sql`UPDATE tracks SET recording_key = 'key ' || id WHERE recording_key IS NULL`);
  planSongs(db, 10);
  const { rows } = selectUnpushed(db, 100, () => null);
  return {
    genres: rows.songs.map((song) => ("genre" in song ? song.genre : undefined)),
    payload: JSON.stringify(rows),
  };
};

/**
 * Runs the pass over [db] until nothing is pending or, given [rounds], until it has nothing left to
 * do; what it told, a batch each.
 */
const passOver = async (
  db: TestDatabase,
  sources: readonly GenreSource[],
  {
    queues = createGenreHostQueues({ sleep: async () => {} }),
    rounds = 0,
  }: { queues?: GenreHostQueues; rounds?: number } = {},
) => {
  const told: (readonly number[])[] = [];
  let decided = 0;
  const classifier = createGenreClassifier({ db, sources, queues });
  const pass = startGenrePass({
    db,
    classifier: {
      classify: (copy, batch) => classifier.classify(copy, batch).finally(() => (decided += 1)),
    },
    sources: sources.map(({ source }) => source),
    streamedSongs: () => new Map(),
    enabled: () => true,
    idle: () => true,
    edited: ({ trackIds }) => told.push(trackIds.toSorted((a, b) => a - b)),
  });
  const version = genreClassificationVersion(sources.map(({ source }) => source));
  for (let turn = 0, quiet = 0, before = -1; turn < 500 && quiet < 5; turn++) {
    if (rounds === 0 && pendingGenreTracks(db, version).length === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 1));
    quiet = decided === before ? quiet + rounds : 0;
    before = decided;
  }
  await pass.stop();
  return told;
};

describe("a probable genre", () => {
  test("is kept beside the song and reaches no file, no genre of its own and no sync payload", async () => {
    const db = await openTestDatabase();
    const blank = addTrack(db, { title: "Night Drive", artist: ARTIST.name });
    const broad = addTrack(db, { title: "Day Ride", artist: ARTIST.name, genre: "Pop" });
    const { sources } = sourcesOf({ deezer: deezerAnswer(["Reggae"]) });
    await classify(db, sources, blank, recordingOf("Night Drive"));
    await classify(db, sources, broad, recordingOf("Day Ride"));
    assert.deepEqual(besideOf(db, blank), ["Reggae", false]);
    assert.deepEqual(besideOf(db, broad), ["Reggae", false]);

    assert.deepEqual([genreOf(db, blank), genreOf(db, broad)], [null, "Pop"]);
    const { genres, payload } = syncedGenres(db);
    assert.deepEqual(genres.toSorted(), ["Pop", null]);
    assert.doesNotMatch(payload, /Reggae/);
    const written = await confirmedTrackGenre({
      db,
      path: pathOf(db, blank),
      lookUp: () => false,
    });
    assert.deepEqual(written, { ok: true, value: null });
    const health = selectLibraryHealthSongs(db);
    assert.ok(health.every((song) => song.genreReplacement == null));
  });

  test("gives its place to the confirmed one, which Fix Songs may write", async () => {
    const db = await openTestDatabase();
    const id = addTrack(db, { title: "Night Drive", artist: ARTIST.name });
    const recording = recordingOf("Night Drive");
    await classify(db, sourcesOf({ deezer: deezerAnswer(["Reggae"]) }).sources, id, recording);
    keepGenreAnswer(db, genreRecordingKey(recording)!, appleAnswer(["Grunge"]));
    const written = await confirmedTrackGenre({ db, path: pathOf(db, id), lookUp: () => false });
    assert.deepEqual(written, { ok: true, value: "Grunge" });
    assert.equal(genreOf(db, id), "Grunge");
    assert.deepEqual(besideOf(db, id), [null, false]);
  });

  test("gives its place beside a broad tag too, once a source confirms", async () => {
    const db = await openTestDatabase();
    const id = addTrack(db, { title: "Night Drive", artist: ARTIST.name, genre: "Pop" });
    const recording = recordingOf("Night Drive");
    const { sources } = sourcesOf({ deezer: deezerAnswer(["Reggae"]) });
    await classify(db, sources, id, recording);
    assert.deepEqual(besideOf(db, id), ["Reggae", false]);
    keepGenreAnswer(db, genreRecordingKey(recording)!, appleAnswer(["Synthpop"]));
    await classify(db, sources, id, recording);
    assert.deepEqual(besideOf(db, id), ["Synthpop", true]);
    assert.equal(genreOf(db, id), "Pop");
  });
});

describe("a genre the file has", () => {
  test("is kept whatever the sources confirm, and a copy without one is still filed", async () => {
    const db = await openTestDatabase();
    const tagged = addTrack(db, { title: "Night Drive", artist: ARTIST.name, genre: "Grunge" });
    const blank = addTrack(db, { title: "Night Drive", artist: ARTIST.name, album: "Best of" });
    const { sources, asked } = sourcesOf({ apple: appleAnswer(["Reggae"]) });
    const recording = recordingOf("Night Drive");
    await classify(db, sources, tagged, recording);
    assert.deepEqual(asked, []);
    await classify(db, sources, blank, recording);
    await classify(db, sources, tagged, recording);
    assert.deepEqual([genreOf(db, tagged), genreOf(db, blank)], ["Grunge", "Reggae"]);
    assert.equal(recordingOfCopy(db, trackGenreCopy(tagged)), null);
  });

  test("a broad one isn't mistaken for the genre Wave wrote on another copy", async () => {
    const db = await openTestDatabase();
    const blank = addTrack(db, { title: "Night Drive", artist: ARTIST.name });
    const tagged = addTrack(db, {
      title: "Night Drive",
      artist: ARTIST.name,
      album: "Best of",
      genre: "Rock",
    });
    const recording = recordingOf("Night Drive");
    const { sources } = sourcesOf({ apple: appleAnswer(["Rock"]) });
    await classify(db, sources, blank, recording);
    assert.equal(genreOf(db, blank), "Rock");
    const decision = await classify(db, sources, tagged, recording);
    assert.equal(decision.reason, "fileTag");
  });

  test("a skipped lookup sees recording and artist answers supplied during the host checks", async () => {
    const db = await openTestDatabase();
    const recording = recordingOf("Night Drive");
    const id = addTrack(db, { title: recording.title, artist: ARTIST.name, genre: "Pop" });
    const { sources, asked } = sourcesOf({});
    const checked: string[] = [];
    const classifier = createGenreClassifier({
      db,
      sources,
      queues: {
        ...createGenreHostQueues({ sleep: async () => {} }),
        open: (host) => {
          checked.push(host);
          if (host === "deezer.test")
            keepGenreAnswer(db, genreRecordingKey(recording)!, deezerAnswer([]));
          if (host === "wikidata.test")
            keepGenreArtistAnswer(
              db,
              { catalogue: "deezer", id: ARTIST.id },
              wikidataAnswer([], { "Night Drive": ["synth-pop"] }),
            );
          return false;
        },
      },
    });
    await classifier.classify({ copy: trackGenreCopy(id), recording });
    assert.deepEqual(checked, ["deezer.test", "wikidata.test"]);
    assert.deepEqual(asked, []);
    assert.deepEqual(besideOf(db, id), ["Synthpop", true]);
    assert.equal(trackGenreDecision(db, id)?.rules, "incomplete");
  });

  test("asks no Apple once Wikidata gives a precise one, and one artist answer serves them all", async () => {
    const db = await openTestDatabase();
    const titles = ["Night Drive", "Day Ride", "Dusk"];
    const { sources, asked } = sourcesOf({
      wikidata: wikidataAnswer(
        [],
        Object.fromEntries(titles.map((title) => [title, ["synth-pop"]])),
      ),
    });
    for (const title of titles) {
      const id = addTrack(db, { title, artist: ARTIST.name, genre: "Pop" });
      await classify(db, sources, id, recordingOf(title));
      assert.deepEqual(besideOf(db, id), ["Synthpop", true]);
    }
    assert.deepEqual(asked, ["deezer Night Drive", "wikidata Night Drive"]);
  });

  test("is decided again when it changes, and its decision goes with the song", async () => {
    const db = await openTestDatabase();
    const id = addTrack(db, { title: "Night Drive", artist: ARTIST.name, genre: "Pop" });
    const { sources } = sourcesOf({});
    await classify(db, sources, id, recordingOf("Night Drive"));
    const version = genreClassificationVersion(sources.map(({ source }) => source));
    const pending = () => pendingGenreTracks(db, version).length;
    assert.equal(pending(), 0);
    const other = addTrack(db, { title: "Dusk", artist: ARTIST.name, genre: "Rock" });
    await classify(db, sources, other, recordingOf("Dusk"));
    db.run(sql`UPDATE tracks SET genre_id = (SELECT id FROM genres WHERE name = 'Rock')
      WHERE id = ${id}`);
    assert.equal(pending(), 1);
    deleteTracksById(db, [id]);
    assert.equal(trackGenreDecision(db, id), null);
  });
});

describe("a tag Wave wrote wrongly", () => {
  const lushLife = { title: "Lush Life", artist: "Zara Larsson", album: "So Good", year: 2017 };
  const recording = { ...recordingOf("Lush Life", "Zara Larsson"), album: "So Good" };
  const zara = { id: 7, name: "Zara Larsson" };
  const offered = async (apple: GenreSourceAnswer) => {
    const db = await openTestDatabase();
    const id = addTrack(db, { ...lushLife, genre: "Melodic Death Metal" });
    const { sources } = sourcesOf({
      deezer: deezerAnswer([], { artist: zara }),
      wikidata: wikidataAnswer(["pop music"]),
      apple,
    });
    await classify(db, sources, id, recording, lushLife.year);
    assert.equal(genreOf(db, id), "Melodic Death Metal");
    const read = async () => selectLibraryHealthSongs(db)[0]!.genreReplacement;
    return { db, id, genre: await read(), read };
  };

  test("is offered its confirmed genre, while the tag is there", async () => {
    const { db, id, genre, read } = await offered(appleAnswer(["Dance"]));
    assert.equal(genre, "Dance");
    addTrack(db, { title: "Other", artist: "Zara Larsson", album: "Other", genre: "House" });
    db.run(sql`UPDATE tracks SET genre_id = (SELECT id FROM genres WHERE name = 'House')
      WHERE id = ${id}`);
    assert.equal(await read(), null);
  });

  test("stays when no source confirms one", async () => {
    assert.equal((await offered(appleAnswer([]))).genre, null);
  });
});

describe("songs already classified", () => {
  test("are decided again from their cached answers, asking those sources nothing", async () => {
    const db = await openTestDatabase();
    const blank = addTrack(db, { title: "Night Drive", artist: ARTIST.name });
    const recording = recordingOf("Night Drive");
    const key = genreRecordingKey(recording)!;
    // Kept by an earlier Wave: Deezer's without the artist's id, which Apple's proves.
    keepGenreAnswer(db, key, deezerAnswer(["Rock"], { version: "deezer/2", artist: null }));
    const apple = appleAnswer([]);
    if (apple.source !== "apple") return;
    keepGenreAnswer(db, key, { ...apple, finding: { ...apple.finding, artist: ARTIST } });
    keepGenreArtistAnswer(
      db,
      { catalogue: "apple", id: ARTIST.id },
      wikidataAnswer([], { "Night Drive": ["reggae"] }),
    );
    const { sources, asked } = sourcesOf({});
    assert.equal(pendingGenreTracks(db, "any").length, 1);
    await classify(db, sources, blank, recording);
    assert.equal(genreOf(db, blank), "Reggae");
    assert.deepEqual(asked, []);
  });

  test("the pass covers tagged songs, and ends", async () => {
    const db = await openTestDatabase();
    const ids = ["Grunge", "Pop", "Rock"].map((genre, at) =>
      addTrack(db, { title: `Song ${at}`, artist: ARTIST.name, genre }),
    );
    const { sources, asked } = sourcesOf({ apple: appleAnswer(["Synthpop"]) });
    const versions = sources.map(({ source }) => source);
    const pass = startGenrePass({
      db,
      classifier: createGenreClassifier({
        db,
        sources,
        queues: createGenreHostQueues({ sleep: async () => {} }),
      }),
      sources: versions,
      streamedSongs: () => new Map(),
      enabled: () => true,
      idle: () => true,
    });
    const pending = () => pendingGenreTracks(db, genreClassificationVersion(versions)).length;
    for (let turn = 0; turn < 500 && pending() > 0; turn++)
      await new Promise((resolve) => setTimeout(resolve, 1));
    await pass.stop();
    assert.equal(pending(), 0);
    assert.deepEqual(
      ids.map((id) => besideOf(db, id)),
      [
        [null, false],
        ["Synthpop", true],
        ["Synthpop", true],
      ],
    );
    assert.ok(!asked.some((lookup) => lookup.endsWith("Song 0")));
  });

  test("sleep noise asks nothing and is no genre to write into a file", async () => {
    const db = await openTestDatabase();
    const title = "Deep Brown Noise";
    const credit = "Sleepy Harbour";
    assert.ok(isNoiseRecording(recordingOf(title, credit), []));
    const id = addTrack(db, { title, artist: credit });
    const { sources, asked } = sourcesOf({});
    await classify(db, sources, id, recordingOf(title, credit));
    assert.deepEqual(asked, []);
    const options = { db, path: pathOf(db, id), lookUp: () => false };
    assert.deepEqual(await confirmedTrackGenre(options), { ok: true, value: null });
  });
});

describe("what the pass tells of a genre beside a tag (#2835)", () => {
  test("a batch tells once of every song whose genre changed, and nothing the next time", async () => {
    const db = await openTestDatabase();
    const [, pop, rock] = ["Grunge", "Pop", "Rock"].map((genre, at) =>
      addTrack(db, { title: `Song ${at}`, artist: ARTIST.name, genre }),
    );
    const { sources } = sourcesOf({ apple: appleAnswer(["Synthpop"]) });
    assert.deepEqual(await passOver(db, sources), [[pop, rock]]);
    // Decided again under other rules, to the same genres.
    db.run(sql`UPDATE track_genre_decisions SET rules = 'older'`);
    assert.deepEqual(await passOver(db, sources), []);
    // A genre that goes is told too.
    db.run(sql`UPDATE track_genre_decisions SET rules = 'older'`);
    db.run(sql`DELETE FROM genre_source_answers`);
    assert.deepEqual(await passOver(db, sourcesOf({}).sources), [[pop, rock]]);
  });

  test("a genre beside the broad one the pass wrote is told when it changes", async () => {
    const db = await openTestDatabase();
    const id = addTrack(db, { title: "Night Drive", artist: ARTIST.name });
    const { sources } = sourcesOf({ apple: appleAnswer(["Rock"]) });
    assert.deepEqual(await passOver(db, sources), [[id]]);
    assert.equal(genreOf(db, id), "Rock");
    keepGenreArtistAnswer(db, { catalogue: "deezer", id: ARTIST.id }, wikidataAnswer(["grunge"]));
    assert.deepEqual(besideOf(db, id), [null, false]);
    db.run(sql`UPDATE track_genre_decisions SET rules = 'older'`);
    const told = await passOver(db, sources);
    assert.equal(genreOf(db, id), "Rock");
    assert.deepEqual(besideOf(db, id), ["Grunge", false]);
    assert.deepEqual(told, [[id]]);
  });
});

/** Songs whose label in the Last.fm index is Nu Metal, as many of their artist's are. */
const LINKIN_PARK = { id: 92, name: "Linkin Park" };
const metal = (title: string) => recordingOf(title, LINKIN_PARK.name);
const known = (genres: readonly string[]) =>
  sourcesOf({
    deezer: deezerAnswer([], { artist: LINKIN_PARK }),
    wikidata: wikidataAnswer(genres),
  });
const offerOf = (db: TestDatabase, id: number) =>
  selectLibraryHealthSongs(db, [id])[0]!.genreReplacement;
const versionOf = (sources: readonly GenreSource[]) =>
  genreClassificationVersion(sources.map(({ source }) => source));
const isPending = (db: TestDatabase, sources: readonly GenreSource[], id: number) =>
  pendingGenreTracks(db, versionOf(sources)).some(({ trackId }) => trackId === id);

describe("a specific Last.fm label", () => {
  const song = { title: "Numb", artist: LINKIN_PARK.name, album: "Meteora", year: 2003 };

  test("is what Library Health offers exactly when the pass takes it", async () => {
    for (const [genres, genre] of [
      [["nu metal"], "Nu Metal"],
      [["pop music"], null],
    ] as const) {
      const db = await openTestDatabase();
      const { sources } = known(genres);
      const tagged = addTrack(db, { ...song, genre: "Rock" });
      const blank = addTrack(db, { ...song, album: "Best of" });
      for (const id of [tagged, blank]) await classify(db, sources, id, metal("Numb"), 2003);
      assert.equal(offerOf(db, tagged), genre);
      assert.equal(genreOf(db, blank), genre);
      // With another tag the offer is no longer about the song.
      db.run(sql`UPDATE tracks SET genres = '["Jazz"]' WHERE id = ${tagged}`);
      assert.equal(offerOf(db, tagged), null);
    }
  });

  test("comes to the same whichever of the artist's songs is decided first", async () => {
    const decided = async (genres: readonly string[], first: number) => {
      const db = await openTestDatabase();
      // Grunge asks nothing; only the untagged song learns who the artist is.
      const ids = [
        addTrack(db, { ...song, genre: "Grunge" }),
        addTrack(db, { ...song, title: "Faint" }),
        addTrack(db, { ...song, title: "Crawling", genre: "Rock" }),
      ];
      db.run(sql`UPDATE track_genre_decisions SET rules = 'older'`);
      const { sources } = known(genres);
      const titles = ["Numb", "Faint", "Crawling"];
      await classify(db, sources, ids[first]!, metal(titles[first]!), 2003);
      await passOver(db, sources);
      assert.deepEqual(pendingGenreTracks(db, versionOf(sources)), []);
      return ids.map((id) => [genreOf(db, id), besideOf(db, id), offerOf(db, id)]);
    };
    const fits = await decided(["nu metal"], 0);
    assert.deepEqual(
      fits.map(([, , offer]) => offer),
      ["Nu Metal", null, "Nu Metal"],
    );
    const refused = await decided(["pop music"], 0);
    assert.ok(refused.every(([, , offer]) => offer === null));
    for (const first of [1, 2]) {
      assert.deepEqual(await decided(["nu metal"], first), fits);
      assert.deepEqual(await decided(["pop music"], first), refused);
    }
  });

  test("waits, asked again later, while Wikidata doesn't answer or lookups are off", async () => {
    const db = await openTestDatabase();
    const id = addTrack(db, song);
    const { sources } = known(["nu metal"]);
    const down = sources.map((source) => ({ ...source, ask: async () => assert.fail("down") }));
    for (const enabled of [true, false]) {
      await createGenreClassifier({
        db,
        sources: down,
        queues: createGenreHostQueues({ sleep: async () => {} }),
        enabled: () => enabled,
      }).classify({ copy: trackGenreCopy(id), recording: metal("Numb"), year: 2003 });
      assert.equal(genreOf(db, id), null);
      assert.deepEqual(besideOf(db, id), ["Nu Metal", false]);
      assert.ok(isPending(db, sources, id));
    }
    await classify(db, sources, id, metal("Numb"), 2003);
    assert.equal(genreOf(db, id), "Nu Metal");
  });

  test("of a stream decided by its artist's other songs is reopened when another artist has the name", async () => {
    const db = await openTestDatabase();
    const { sources, asked } = known(["nu metal"]);
    const blank = addTrack(db, { ...song, title: "Faint" });
    await classify(db, sources, blank, metal("Faint"), 2003);
    asked.length = 0;
    const classifier = createGenreClassifier({
      db,
      sources,
      queues: createGenreHostQueues({ sleep: async () => {} }),
    });
    await classifier.classify({ copy: videoGenreCopy("v1"), recording: metal("Numb"), year: 2003 });
    assert.deepEqual(asked, []);
    const rules = () => genreClassification(db, genreRecordingKey(metal("Numb"))!)!.rules;
    assert.equal(rules(), versionOf(sources));
    const other = sourcesOf({
      deezer: deezerAnswer([], { artist: { ...LINKIN_PARK, id: 7 } }),
      wikidata: wikidataAnswer(["jazz"]),
    });
    const homonym = addTrack(db, { ...song, title: "Blue Room" });
    await classify(db, other.sources, homonym, metal("Blue Room"));
    assert.notEqual(rules(), versionOf(sources));
  });
});

describe("an artist Wikidata never answers for", () => {
  test("is asked once a round, and doesn't hold up the artists after them", async () => {
    const db = await openTestDatabase();
    const songs = ["Broken", "Aurora", "Borealis"].flatMap((name) =>
      [1, 2, 3, 4].map((at) => ({ title: `${name} ${at}`, artist: `${name} Band` })),
    );
    for (const song of songs) addTrack(db, { ...song, genre: "Rock" });
    const asked: number[] = [];
    let now = 0;
    const id = (credit: string) => ["Broken Band", "Aurora Band", "Borealis Band"].indexOf(credit);
    const sources: GenreSource[] = [
      {
        source: DEEZER_GENRE_SOURCE,
        host: "deezer.test",
        ask: async ({ credit }) =>
          deezerAnswer([], { artist: { id: 1 + id(credit), name: credit } }),
      },
      {
        source: WIKIDATA_GENRE_SOURCE,
        host: "wikidata.test",
        ask: async (_recording, _request, _now, artist) => {
          asked.push(artist!.id);
          if (artist!.id === 1) throw new Error("HTTP 500");
          return wikidataAnswer(["grunge"]);
        },
      },
    ];
    const queues = createGenreHostQueues({ sleep: async () => {}, now: () => now });
    const round = () => passOver(db, sources, { queues, rounds: 1 });
    await round();
    assert.deepEqual(asked, [1, 2, 3]);
    const left = () => pendingGenreTracks(db, versionOf(sources)).length;
    assert.equal(left(), 4);
    // Soon after, a round asks nobody; later, once more.
    await round();
    assert.equal(asked.length, 3);
    now += 2 * GENRE_HOST_PAUSE_MS;
    await round();
    assert.deepEqual(asked, [1, 2, 3, 1]);
    now += 2 * GENRE_HOST_PAUSE_MS;
    await round();
    assert.equal(asked.length, 4);
    assert.equal(left(), 4);
  });
});

describe("the genre Fix Songs asks for", () => {
  const queues = () => createGenreHostQueues({ sleep: async () => {} });

  test("tells a source that didn't answer from there being none", async () => {
    const db = await openTestDatabase();
    const id = addTrack(db, { title: "Night Drive", artist: ARTIST.name });
    const { sources } = sourcesOf({});
    const down = sources.map((source) => ({ ...source, ask: async () => assert.fail("down") }));
    const options = { db, path: pathOf(db, id), lookUp: () => true };
    assert.deepEqual(await confirmedTrackGenre(options, { sources: down, queues: queues() }), {
      ok: false,
    });
    const off = { ...options, lookUp: () => false };
    assert.deepEqual(await confirmedTrackGenre(off, { sources: down, queues: queues() }), {
      ok: true,
      value: null,
    });
    assert.deepEqual(await confirmedTrackGenre(options, { sources, queues: queues() }), {
      ok: true,
      value: null,
    });
  });

  test("says which songs changed, as the pass does", async () => {
    const db = await openTestDatabase();
    const id = addTrack(db, { title: "Night Drive", artist: ARTIST.name });
    const { sources } = sourcesOf({ apple: appleAnswer(["Grunge"]) });
    const told: GenresEdited[] = [];
    const options = {
      db,
      path: pathOf(db, id),
      lookUp: () => true,
      edited: (edited: GenresEdited) => told.push(edited),
    };
    for (let time = 0; time < 2; time++)
      assert.deepEqual(await confirmedTrackGenre(options, { sources, queues: queues() }), {
        ok: true,
        value: "Grunge",
      });
    assert.deepEqual(told, [{ trackIds: [id], videoIds: [] }]);
  });
});
