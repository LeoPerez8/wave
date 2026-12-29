/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { normalizeTrack, type ExplicitFlag } from "@wave/core";

import { eq, sql } from "drizzle-orm";

import type { IndexedTrack } from "../types.ts";
import { creditSplits } from "./credits.ts";
import { saveBatch } from "./save.ts";
import * as schema from "./schema.ts";
import {
  selectPartyFiles,
  selectKnownFiles,
  selectLibraryHealthSongs,
  selectLibraryLookupSongs,
  selectOrbitTracks,
  selectRecordingTracks,
  markVideoAlbumNotFound,
  selectAlbumMates,
  selectSongFile,
  selectSongGenres,
  selectSongWithVideo,
  selectRecordingKeys,
  selectVideoIds,
  trackQuery,
} from "./tracks.ts";
import {
  addMissingSong,
  addTrack,
  migrateTestDatabase,
  traceQueries,
  openTestDatabase,
} from "./testDatabase.ts";

/** A file as the scanner reads it, with the flag its advisory tag gives. */
const scanned = (title: string, explicit: ExplicitFlag): IndexedTrack => ({
  ...normalizeTrack({
    path: `/Music/${title}.m4a`,
    title,
    artist: "Kendrick Lamar",
    durationMs: 1,
  }),
  sizeBytes: 1_000,
  modifiedAt: 0,
  sampleRate: null,
  bitrateKbps: null,
  artworkHash: null,
  hasLyrics: false,
  explicit,
});

const explicitByTitle = (db: Awaited<ReturnType<typeof openTestDatabase>>) =>
  Object.fromEntries(
    trackQuery(db)
      .all()
      .map(({ title, explicit }) => [title, explicit]),
  );

/** A file whose genre tag has [genres] as its values, as the scanner reads it. */
const genreTagged = (title: string, genres: readonly string[]): IndexedTrack => ({
  ...scanned(title, "unknown"),
  ...normalizeTrack({ path: `/Music/${title}.flac`, title, genre: genres[0], genres }),
});

describe("selectSongGenres", () => {
  test("gives every value of the songs' multi-value genre tags, while the Library files them under the first", async () => {
    const db = await openTestDatabase();
    saveBatch(
      db,
      creditSplits(),
      [
        genreTagged("Like a Villain", ["Metalcore", "Electronic"]),
        genreTagged("Teardrop", ["Trip-Hop"]),
        genreTagged("Untagged", []),
      ],
      [],
      [],
      1_000,
    );
    const ids = Object.fromEntries(
      trackQuery(db)
        .all()
        .map(({ id, title }) => [title, id]),
    );
    assert.deepEqual(selectSongGenres(db), [
      { id: ids["Like a Villain"], genres: ["Metalcore", "Electronic"] },
    ]);
    assert.deepEqual(
      Object.fromEntries(
        trackQuery(db)
          .all()
          .map(({ title, genre }) => [title, genre]),
      ),
      { "Like a Villain": "Metalcore", Teardrop: "Trip-Hop", Untagged: null },
    );
  });

  test("a song saved again with a single genre has only that one", async () => {
    const db = await openTestDatabase();
    saveBatch(db, creditSplits(), [genreTagged("Song", ["Metalcore", "Rock"])], [], [], 1_000);
    saveBatch(db, creditSplits(), [genreTagged("Song", ["Rock"])], [], [], 2_000);
    assert.deepEqual(selectSongGenres(db), []);
  });
  test("leaves out a song whose stored values can't be read, and reads the others", async () => {
    const db = await openTestDatabase();
    saveBatch(
      db,
      creditSplits(),
      [
        genreTagged("Broken", ["Metalcore", "Rock"]),
        genreTagged("Not a list", ["Metalcore", "Rock"]),
        genreTagged("Not text", ["Metalcore", "Rock"]),
        genreTagged("Fine", ["Rock", "Pop"]),
      ],
      [],
      [],
      1_000,
    );
    const ids = Object.fromEntries(
      trackQuery(db)
        .all()
        .map(({ id, title }) => [title, id]),
    );
    const corrupt = (title: string, genres: string) =>
      db.update(schema.tracks).set({ genres }).where(eq(schema.tracks.id, ids[title]!)).run();
    corrupt("Broken", '["Metalcore",');
    corrupt("Not a list", '{"genre":"Rock"}');
    corrupt("Not text", "[1, 2]");
    assert.deepEqual(selectSongGenres(db), [{ id: ids["Fine"], genres: ["Rock", "Pop"] }]);
  });
});

test("a party reads local files with only the fields needed for the catalogue and private lookup", async () => {
  const db = await openTestDatabase();
  addMissingSong(db, { title: "Gone" });
  const id = addTrack(db, { title: "Teardrop", artist: "Massive Attack" });
  const files = selectPartyFiles(db);
  assert.deepEqual(
    files.map((file) => file.id),
    [id],
  );
  assert.equal(files[0]?.artist, "Massive Attack");
  assert.deepEqual(Object.keys(files[0]!).sort(), [
    "album",
    "artist",
    "durationMs",
    "explicit",
    "id",
    "path",
    "thumbPath",
    "title",
  ]);
});

test("a song's file is read with its bitrate and size; a missing song has none", async () => {
  const db = await openTestDatabase();
  const flac = { ...scanned("Alright", "unknown"), bitrateKbps: 912, sizeBytes: 32_400_000 };
  saveBatch(db, creditSplits(), [scanned("Money Trees", "unknown"), flac], [], [], 1_000);
  const { id } = trackQuery(db)
    .all()
    .find(({ title }) => title === "Alright")!;
  assert.deepEqual(selectSongFile(db, id), {
    path: "/Music/Alright.m4a",
    bitrateKbps: 912,
    sizeBytes: 32_400_000,
  });
  db.run(sql`UPDATE tracks SET path = NULL WHERE id = ${id}`);
  assert.equal(selectSongFile(db, id), null);
  assert.equal(selectSongFile(db, 9_999), null);
});

describe("selectLibraryHealthSongs", () => {
  test("reads every Library file, or only the Tracks a run just wrote", async () => {
    const db = await openTestDatabase();
    const teardrop = addTrack(db, { title: "Teardrop", artist: "Massive Attack" });
    const airbag = addTrack(db, { title: "Airbag", artist: "Radiohead", hasLyrics: true });
    assert.deepEqual(
      selectLibraryHealthSongs(db).map((song) => song.title),
      ["Airbag", "Teardrop"],
    );
    db.run(sql`UPDATE tracks SET disc_number = 2, track_number = 3 WHERE id = ${airbag}`);
    const [one] = selectLibraryHealthSongs(db, [airbag]);
    assert.equal(one?.id, airbag);
    assert.equal(one?.discNumber, 2);
    assert.equal(one?.trackNumber, 3);
    assert.equal(selectLibraryLookupSongs(db).find((s) => s.title === "Airbag")?.discNumber, 2);
    assert.equal(one?.hasLyrics, true);
    assert.deepEqual(
      selectLibraryHealthSongs(db, [teardrop, 999]).map((song) => song.id),
      [teardrop],
    );
  });
});

describe("selectLibraryLookupSongs", () => {
  test("lists every song with what a lookup sends and the tags it may lack", async () => {
    const db = await openTestDatabase();
    addTrack(db, {
      title: "Teardrop",
      artist: "Massive Attack",
      album: "Mezzanine",
      durationMs: 330_000,
      genre: "Trip-Hop",
      hasLyrics: true,
      trackNumber: 3,
      year: 1998,
      explicit: "clean",
      artworkHash: "mezzanine",
    });
    addTrack(db, { title: "Airbag", artist: "Radiohead", album: "OK Computer" });
    assert.deepEqual(selectLibraryLookupSongs(db), [
      {
        id: 2,
        path: "/Music/OK Computer/Airbag.mp3",
        videoId: null,
        title: "Airbag",
        artist: "Radiohead",
        album: "OK Computer",
        durationMs: 180_000,
        genre: null,
        hasLyrics: false,
        trackNumber: null,
        discNumber: null,
        year: null,
        explicit: "unknown",
        thumbPath: null,
        albumless: null,
      },
      {
        id: 1,
        path: "/Music/Mezzanine/Teardrop.mp3",
        videoId: null,
        title: "Teardrop",
        artist: "Massive Attack",
        album: "Mezzanine",
        durationMs: 330_000,
        genre: "Trip-Hop",
        hasLyrics: true,
        trackNumber: 3,
        discNumber: null,
        year: 1998,
        explicit: "clean",
        thumbPath: "/covers/mezzanine.thumb.jpg",
        albumless: null,
      },
    ]);
  });
});

test("a song's album mates give its album's years, and say when it's alone there", async () => {
  const db = await openTestDatabase();
  const ids = ["Farol", "Vento", "Areia"].map((title) => addTrack(db, { title, album: "Marés" }));
  addTrack(db, { title: "Outra", album: "Pedra", year: 1990 });
  db.run(sql`UPDATE tracks SET year = 2017 WHERE id = ${ids[1]}`);
  const pathOf = (title: string) =>
    selectLibraryLookupSongs(db).find((song) => song.title === title)!.path;
  const mates = (title: string) => selectAlbumMates(db, pathOf(title));
  assert.deepEqual(mates("Farol"), { years: [2017], alone: false });
  assert.deepEqual(mates("Vento"), { years: [], alone: false });
  assert.deepEqual(mates("Outra"), { years: [], alone: true });
  assert.deepEqual(selectAlbumMates(db, "/Music/gone.mp3"), { years: [], alone: false });
  // A compilation filed under each of its artists is still one album.
  addTrack(db, { title: "Um", artist: "A", album: "Hits", year: 2001 });
  addTrack(db, { title: "Dois", artist: "B", album: "Hits", year: 2002 });
  assert.deepEqual(mates("Um"), { years: [], alone: false });
});

describe("albumless", () => {
  test("a music video with no album is looked up on Deezer once; an answer with nothing marks it", async () => {
    const db = await openTestDatabase();
    const video = addTrack(db, { title: "Jumpsuit", album: "Unknown Album" });
    addTrack(db, { title: "Demo", album: "Unknown Album" });
    db.run(sql`UPDATE tracks SET video_id = 'UOUBW8bkjQ4' WHERE id = ${video}`);
    const albumless = () =>
      selectLibraryLookupSongs(db).map(({ title, albumless }) => ({ title, albumless }));
    assert.deepEqual(albumless(), [
      { title: "Demo", albumless: "song" },
      { title: "Jumpsuit", albumless: "video" },
    ]);
    const path = selectLibraryLookupSongs(db).find((song) => song.title === "Jumpsuit")!.path;
    markVideoAlbumNotFound(db, path);
    assert.deepEqual(albumless(), [
      { title: "Demo", albumless: "song" },
      { title: "Jumpsuit", albumless: "song" },
    ]);
  });
});

describe("trackQuery", () => {
  test("song rows carry the genre and lyrics Fix Song looks at", async () => {
    const db = await openTestDatabase();
    addTrack(db, { title: "Teardrop", genre: "Trip-Hop", hasLyrics: true });
    addTrack(db, { title: "Airbag" });
    const rows = trackQuery(db)
      .all()
      .map(({ title, genre, hasLyrics }) => ({ title, genre, hasLyrics }))
      .toSorted((a, b) => a.title.localeCompare(b.title));
    assert.deepEqual(rows, [
      { title: "Airbag", genre: null, hasLyrics: false },
      { title: "Teardrop", genre: "Trip-Hop", hasLyrics: true },
    ]);
  });
});

describe("explicit songs", () => {
  test("song rows carry the flag a scan read from each file's advisory tag", async () => {
    const db = await openTestDatabase();
    saveBatch(
      db,
      creditSplits(),
      [scanned("HUMBLE.", "explicit"), scanned("LOVE.", "clean"), scanned("DNA.", "unknown")],
      [],
      [],
      0,
    );
    assert.deepEqual(explicitByTitle(db), {
      "HUMBLE.": "explicit",
      "LOVE.": "clean",
      "DNA.": "unknown",
    });
  });

  test("a rescan takes the flag the file has now", async () => {
    const db = await openTestDatabase();
    saveBatch(db, creditSplits(), [scanned("HUMBLE.", "unknown")], [], [], 0);
    saveBatch(db, creditSplits(), [scanned("HUMBLE.", "explicit")], [], [], 0);
    assert.deepEqual(explicitByTitle(db), { "HUMBLE.": "explicit" });
  });
});

describe("saveBatch", () => {
  test("names the tracks it saved, new and already indexed, so a download's landing can say which", async () => {
    const db = await openTestDatabase();
    const first = saveBatch(db, creditSplits(), [scanned("DNA.", "explicit")], [], [], 1);
    const again = saveBatch(
      db,
      creditSplits(),
      [scanned("DNA.", "explicit"), scanned("HUMBLE.", "explicit")],
      [],
      [],
      2,
    );
    const ids = Object.fromEntries(
      trackQuery(db)
        .all()
        .map(({ id, title }) => [title, id]),
    );
    assert.deepEqual(first.trackIds, [ids["DNA."]]);
    assert.deepEqual(again.trackIds, [ids["DNA."], ids["HUMBLE."]]);
  });
});

describe("selectKnownFiles", () => {
  test("gives an incremental scan the indexed files under the roots, with what tells a voice note", async () => {
    const db = await openTestDatabase();
    addTrack(db, { title: "Airbag", album: "OK Computer", artist: "Radiohead", addedAt: 1_234 });
    assert.deepEqual(selectKnownFiles(db, ["/Music"]), [
      {
        path: "/Music/OK Computer/Airbag.mp3",
        sizeBytes: 1_000,
        modifiedAt: 1_234,
        durationMs: 180_000,
        artist: "Radiohead",
      },
    ]);
    assert.deepEqual(selectKnownFiles(db, ["/Other"]), []);
  });

  test("a song indexed before Wave recorded lyrics is read again by the next scan", async () => {
    const old = await openTestDatabase({ through: "0010_play_credits" });
    addTrack(old, { title: "Airbag", album: "OK Computer", genre: "Rock", addedAt: 1_234 });
    await migrateTestDatabase(old);
    const [known] = selectKnownFiles(old, ["/Music"]);
    assert.equal(known?.path, "/Music/OK Computer/Airbag.mp3");
    // Not the file's modification time: the scan sees it as changed and reads it.
    assert.notEqual(known?.modifiedAt, 1_234);
    assert.equal(selectLibraryLookupSongs(old)[0]?.hasLyrics, false);
  });

  test("a song indexed before Wave read advisory tags is read again by the next scan, unknown until then", async () => {
    const old = await openTestDatabase({ through: "0025_unsearched_titles" });
    addTrack(old, { title: "Airbag", album: "OK Computer", addedAt: 1_234 });
    await migrateTestDatabase(old);
    const [known] = selectKnownFiles(old, ["/Music"]);
    assert.equal(known?.path, "/Music/OK Computer/Airbag.mp3");
    assert.notEqual(known?.modifiedAt, 1_234);
    assert.deepEqual(explicitByTitle(old), { Airbag: "unknown" });
  });

  test("a song indexed before Wave read every value of an artist tag is read again by the next scan", async () => {
    const old = await openTestDatabase({ through: "0014_yt_artists" });
    addTrack(old, { title: "boyfriend", artist: "Ariana Grande, Social House", addedAt: 1_234 });
    await migrateTestDatabase(old);
    const [known] = selectKnownFiles(old, ["/Music"]);
    assert.equal(known?.path, "/Music/boyfriend (single)/boyfriend.mp3");
    assert.notEqual(known?.modifiedAt, 1_234);
  });

  test("a song indexed before Wave read every value of a genre tag is read again by the next scan", async () => {
    const old = await openTestDatabase({ through: "0031_streamed_songs" });
    addTrack(old, { title: "Airbag", album: "OK Computer", genre: "Rock", addedAt: 1_234 });
    await migrateTestDatabase(old);
    const [known] = selectKnownFiles(old, ["/Music"]);
    assert.equal(known?.path, "/Music/OK Computer/Airbag.mp3");
    assert.notEqual(known?.modifiedAt, 1_234);
    assert.deepEqual(selectSongGenres(old), []);
  });
});

describe("selectVideoIds", () => {
  test("gives the YouTube video id each song was downloaded from, leaving out those without one", async () => {
    const db = await openTestDatabase();
    const lucky = addTrack(db, { title: "Get Lucky" });
    const local = addTrack(db, { title: "Ripped" });
    db.update(schema.tracks).set({ videoId: "abc" }).where(eq(schema.tracks.id, lucky)).run();
    assert.deepEqual(selectVideoIds(db, [lucky, local, 999]), new Map([[lucky, "abc"]]));
  });
});

describe("selectRecordingKeys", () => {
  test("gives each song's recording key, leaving out those not keyed yet", async () => {
    const db = await openTestDatabase();
    const keyed = addTrack(db, { title: "Get Lucky" });
    const unkeyed = addTrack(db, { title: "Ripped" });
    db.update(schema.tracks)
      .set({ recordingKey: "ram\u001fdaft punk\u001fget lucky" })
      .where(eq(schema.tracks.id, keyed))
      .run();
    db.update(schema.tracks).set({ recordingKey: null }).where(eq(schema.tracks.id, unkeyed)).run();
    assert.deepEqual(
      selectRecordingKeys(db, [keyed, unkeyed, 999]),
      new Map([[keyed, "ram\u001fdaft punk\u001fget lucky"]]),
    );
    assert.deepEqual(selectRecordingKeys(db, []), new Map());
  });
});

describe("selectSongWithVideo", () => {
  test("gives the song with a file here that was downloaded from the video, or null", async () => {
    const db = await openTestDatabase();
    const lucky = addTrack(db, { title: "Get Lucky" });
    const gone = addMissingSong(db, { title: "Around the World" });
    addTrack(db, { title: "Ripped" });
    db.update(schema.tracks).set({ videoId: "abc" }).where(eq(schema.tracks.id, lucky)).run();
    db.update(schema.tracks).set({ videoId: "def" }).where(eq(schema.tracks.id, gone)).run();
    assert.equal(selectSongWithVideo(db, "abc"), lucky);
    assert.equal(selectSongWithVideo(db, "def"), null);
    assert.equal(selectSongWithVideo(db, "xyz"), null);
  });
});

describe("selectRecordingTracks", () => {
  test("gives the Library's song of each recording key, one with a file before a missing one", async () => {
    const db = await openTestDatabase();
    const here = addTrack(db, { title: "Get Lucky" });
    const gone = addMissingSong(db, { title: "Get Lucky (gone)" });
    const away = addMissingSong(db, { title: "Around the World" });
    addTrack(db, { title: "Ripped" });
    const key = (id: number, recordingKey: string) =>
      db.update(schema.tracks).set({ recordingKey }).where(eq(schema.tracks.id, id)).run();
    key(gone, "lucky");
    key(here, "lucky");
    key(away, "world");
    assert.deepEqual(
      selectRecordingTracks(db, ["lucky", "world", "nothing"]),
      new Map([
        ["lucky", { id: here, playable: true }],
        ["world", { id: away, playable: false }],
      ]),
    );
  });
});

describe("selectOrbitTracks", () => {
  test("gives each song's stored recording key, video and album artist, leaving out those not there", async () => {
    const db = await openTestDatabase();
    const lucky = addTrack(db, {
      title: "Get Lucky",
      artist: "Daft Punk",
      albumArtist: "Daft Punk",
    });
    const gone = addMissingSong(db, { title: "Around the World", artist: "Daft Punk" });
    db.update(schema.tracks)
      .set({ recordingKey: "lucky", videoId: "abc" })
      .where(eq(schema.tracks.id, lucky))
      .run();
    db.update(schema.tracks).set({ recordingKey: null }).where(eq(schema.tracks.id, gone)).run();
    const { result, queries } = traceQueries(db, () =>
      selectOrbitTracks(db, [lucky, gone, ...Array<number>(40000).fill(999)]),
    );
    assert.equal(queries.length, 1);
    assert.deepEqual(
      result,
      new Map([
        [lucky, { recordingKey: "lucky", videoId: "abc", albumArtist: "Daft Punk" }],
        [gone, { recordingKey: null, videoId: null, albumArtist: "Daft Punk" }],
      ]),
    );
  });
});

test("release date migration keeps library rows and requests a tag reread", async () => {
  const before = await openTestDatabase({ through: "0051_skipped_files" });
  addTrack(before, { title: "Saved song", year: 2005 });
  await migrateTestDatabase(before);
  const db = before;
  const rows = db.select().from(schema.tracks).all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.title, "Saved song");
  assert.equal(rows[0]?.year, 2005);
  assert.equal(rows[0]?.releaseDate, null);
  assert.equal(rows[0]?.modifiedAt, 0);
});

test("scanning and rescanning preserves an original date separately from album Year", async () => {
  const db = await openTestDatabase();
  const file = {
    ...scanned("Original", "unknown"),
    ...normalizeTrack({
      path: "/Music/Original.m4a",
      title: "Original",
      album: "Compilation",
      year: "2005",
      releaseDate: "1985-06-21",
    }),
  };
  for (const now of [10, 20]) {
    saveBatch(db, creditSplits(), [file], [], [], now);
    const row = trackQuery(db).get();
    assert.equal(row?.releaseDate, "1985-06-21");
    assert.equal(row?.year, 2005);
    assert.equal(db.select().from(schema.albums).get()?.year, 2005);
  }
});

test("a scan without original-date tags retains a looked-up first release date", async () => {
  const db = await openTestDatabase();
  const file = scanned("Looked up", "unknown");
  saveBatch(db, creditSplits(), [{ ...file, releaseDate: "1985" }], [], [], 10);
  saveBatch(db, creditSplits(), [{ ...file, releaseDate: null }], [], [], 20);
  assert.equal(trackQuery(db).get()?.releaseDate, "1985");
  saveBatch(db, creditSplits(), [{ ...file, releaseDate: "1984" }], [], [], 30);
  assert.equal(trackQuery(db).get()?.releaseDate, "1984");
});
