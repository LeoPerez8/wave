import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { downloadJournalPaths, readWaveLibrary } from "./wave-library.ts";

/** A Java serialization string record (TC_STRING): 0x74, a 2-byte length, then the bytes. */
const javaString = (text: string): Buffer => {
  const bytes = Buffer.from(text, "utf8");
  const length = Buffer.alloc(2);
  length.writeUInt16BE(bytes.length);
  return Buffer.concat([Buffer.from([0x74]), length, bytes]);
};

test("reads the file paths a download journal names, whatever the separators", () => {
  const journal = Buffer.concat([
    Buffer.from([0xac, 0xed, 0x00, 0x05]),
    javaString("targetPath"),
    javaString("C:\\Music\\Wave\\Song.m4a"),
    javaString("youtube"),
    javaString("/storage/emulated/0/Music/Other.opus"),
  ]);
  assert.deepEqual([...downloadJournalPaths(journal)].sort(), [
    "/storage/emulated/0/Music/Other.opus",
    "c:/music/wave/song.m4a",
  ]);
});

const libraryDatabase = (withFeatures: boolean): DatabaseSync => {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE genres (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE albums (id INTEGER PRIMARY KEY, title TEXT);
    CREATE TABLE tracks (id INTEGER PRIMARY KEY, path TEXT, video_id TEXT, title TEXT,
      artist_credit TEXT, album_id INTEGER, duration_ms INTEGER, genre_id INTEGER, genres TEXT);
    INSERT INTO genres VALUES (1, 'Deep House'), (2, 'Rock');
    INSERT INTO albums VALUES (1, 'Harbor');
    INSERT INTO tracks VALUES
      (1, 'C:/Music/Wave/Song.m4a', 'aaaaaaaaaaa', 'Harbor Lights', 'The Tides', 1, 200000, 1, NULL),
      (2, 'C:/Music/Ripped/Old.mp3', NULL, 'Quiet Room', 'Other Band', NULL, 150000, NULL, NULL),
      (3, NULL, 'bbbbbbbbbbb', 'Streamed', 'Someone', NULL, 180000, 2, '["Rock","Metalcore"]');
  `);
  if (withFeatures)
    db.exec(`
      ALTER TABLE tracks ADD COLUMN isrc TEXT;
      UPDATE tracks SET isrc = CASE id WHEN 1 THEN 'X' WHEN 2 THEN 'Y' END;
      CREATE TABLE dj_library_mood_features (track_id INTEGER PRIMARY KEY, isrc TEXT,
        energy REAL, valence REAL, acousticness REAL, mode INTEGER, checked_at INTEGER);
      INSERT INTO dj_library_mood_features VALUES (1, 'X', 0.8, 0.6, 0.1, 1, 0), (2, 'Y', NULL, NULL, NULL, NULL, 0);
    `);
  return db;
};

test("sorts a device's Library into downloads, imports and saved streams with their tags", () => {
  const { copies, featureCache } = readWaveLibrary(
    libraryDatabase(false),
    new Set(["c:/music/wave/song.m4a"]),
  );
  assert.equal(featureCache, false);
  assert.deepEqual(
    copies.map(({ source, title, album, genre, videoId, styleClaims }) => ({
      source,
      title,
      album,
      genre,
      videoId,
      styleClaims,
    })),
    [
      {
        source: "download",
        title: "Harbor Lights",
        album: "Harbor",
        genre: "Deep House",
        videoId: "aaaaaaaaaaa",
        styleClaims: [{ origin: "library-tag", styles: ["deephouse"] }],
      },
      {
        source: "import",
        title: "Quiet Room",
        album: null,
        genre: null,
        videoId: null,
        styleClaims: [],
      },
      {
        source: "saved-stream",
        title: "Streamed",
        album: null,
        genre: "Rock",
        videoId: "bbbbbbbbbbb",
        styleClaims: [{ origin: "library-tag", styles: ["metalcoreposthardcore"] }],
      },
    ],
  );
});

test("without a download journal a file's source is unknown, not an import", () => {
  const { copies } = readWaveLibrary(libraryDatabase(false), null);
  assert.deepEqual(
    copies.map((copy) => copy.source),
    ["file", "file", "saved-stream"],
  );
});

test("reads the phone's feature cache: a row without a value is a miss, no row is unknown", () => {
  const { copies, featureCache } = readWaveLibrary(libraryDatabase(true), null);
  assert.equal(featureCache, true);
  assert.deepEqual(copies[0]!.fields, { energy: 0.8, valence: 0.6, acousticness: 0.1, mode: 1 });
  assert.deepEqual(copies[1]!.states, {
    energy: "miss",
    valence: "miss",
    acousticness: "miss",
    mode: "miss",
  });
  assert.equal(copies[2]!.fields, undefined);
  assert.equal(copies[2]!.states, undefined);
});

test("a changed or removed ISRC invalidates cached values and misses", () => {
  const db = libraryDatabase(true);
  db.exec("UPDATE tracks SET isrc = 'Z' WHERE id = 1; UPDATE tracks SET isrc = NULL WHERE id = 2");
  const { copies } = readWaveLibrary(db, null);
  assert.equal(copies[0]!.fields, undefined);
  assert.equal(copies[1]!.states, undefined);
});

test("video cache covers saved streams and downloads even without a file cache", () => {
  const db = libraryDatabase(false);
  db.exec(`
    CREATE TABLE dj_mood_features (video_id TEXT PRIMARY KEY, energy REAL, valence REAL,
      acousticness REAL, mode INTEGER);
    INSERT INTO dj_mood_features VALUES ('aaaaaaaaaaa', 0.4, 0.5, 0.6, 0),
      ('bbbbbbbbbbb', 0.1, 0.2, 0.3, 1);
  `);
  const { copies, featureCache } = readWaveLibrary(db, null);
  assert.equal(featureCache, true);
  assert.equal(copies[0]!.fields?.mode, 0);
  assert.deepEqual(copies[2]!.fields, { energy: 0.1, valence: 0.2, acousticness: 0.3, mode: 1 });
});

test("the current Library counts partial and secondary evidence and separates retries from misses", () => {
  const db = libraryDatabase(true);
  db.exec(`CREATE TABLE sound_profiles(recording TEXT,evidence TEXT,failures INTEGER);
 CREATE VIEW library_sound_identity AS SELECT id,title AS recording FROM tracks;
 CREATE VIEW library_video_sound AS SELECT id,NULL AS energy,NULL AS valence,NULL AS acousticness,NULL AS mode FROM tracks WHERE 0;
 INSERT INTO sound_profiles VALUES ('Harbor Lights','{"energy":{"value":0},"tempo":{"value":130}}',1);`);
  const { copies } = readWaveLibrary(db, null);
  assert.deepEqual(copies[0]?.fields, { energy: 0, tempo: 130 });
  assert.equal(copies[0]?.states?.valence, "pending");
  assert.equal(copies[1]?.states, undefined);
});
