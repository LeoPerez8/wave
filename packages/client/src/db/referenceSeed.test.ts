import { test } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";
import initSqlJs from "sql.js";
import * as Effect from "effect/Effect";
import { savedQueueState } from "@wave/core";

import { databaseFollowStore } from "../follows/followStore.ts";
import { readHomeFollowSnapshot } from "../follows/homeFollowSnapshot.ts";

import { creditSplits } from "./credits.ts";
import { readFollowReleases } from "./followReleases.ts";
import { loadPlayback } from "./playback.ts";
import { selectKnownVideos } from "./mixKnown.ts";
import {
  buildReferenceDatabase,
  referenceCatalogue,
  referenceFixture,
  scannedTrack,
  seedReferenceLibrary,
  type ReferenceSize,
} from "./referenceSeed.ts";
import { saveBatch } from "./save.ts";
import { openTestDatabase, snapshotTestDatabase, type TestDatabase } from "./testDatabase.ts";

const SMALL: ReferenceSize = {
  songs: 120,
  artists: 30,
  albums: 50,
  playlists: 6,
  playlistEntries: 700,
  knownVideos: 500,
  plays: 400,
  follows: 3,
  favorites: 10,
  releasesPerFollow: 2,
  queue: 5,
};

const ROOT = "/storage/emulated/0/Music";
const facts = { sizeBytes: 4_000, modifiedAt: 1_700_000_000_000 };
const NOW = 1_760_000_000_000;
const DAY_MS = 86_400_000;

const count = (db: TestDatabase, table: string, where = ""): number =>
  db.get<{ n: number }>(sql.raw(`SELECT count(*) AS n FROM ${table} ${where}`))!.n;

/** The seeded Library, built once per file; each test gets its own copy. */
let seed: Promise<() => Promise<TestDatabase>> | undefined;

const seeded = async () => {
  const catalogue = referenceCatalogue(SMALL);
  seed ??= openTestDatabase().then((db) => {
    seedReferenceLibrary(db, catalogue, { root: ROOT, facts: () => facts, now: NOW });
    return snapshotTestDatabase(db);
  });
  return { db: await (await seed)(), catalogue };
};

test("the catalogue is the same every time and every file has a path of its own", () => {
  const a = referenceCatalogue(SMALL);
  const b = referenceCatalogue(SMALL);
  assert.deepEqual(a, b);
  assert.equal(a.songs.length, SMALL.songs);
  assert.equal(new Set(a.songs.map((song) => song.file)).size, SMALL.songs);
  assert.equal(new Set(a.songs.map((song) => song.artist)).size, SMALL.artists);
  assert.equal(new Set(a.songs.map((song) => `${song.artist}\n${song.album}`)).size, SMALL.albums);
  // Names stay plain so no credit splits and no voice-note rule skips a file.
  for (const song of a.songs) {
    assert.match(song.file, /^[A-Za-z0-9 ]+\/[A-Za-z0-9 ]+\/\d{2} [A-Za-z0-9 ]+\.mp3$/);
    assert.ok(song.durationMs >= 120_000);
  }
});

test("the seeded Library holds the catalogue's songs, artists and albums", async () => {
  const { db } = await seeded();
  assert.equal(count(db, "tracks", "WHERE path IS NOT NULL"), SMALL.songs);
  assert.equal(count(db, "albums"), SMALL.albums);
  assert.equal(count(db, "artists"), SMALL.artists);
  assert.equal(count(db, "scan_roots"), 1);
  assert.equal(count(db, "scan_roots", "WHERE last_scanned_at IS NOT NULL"), 1);
});

test("a seed with lyrics marks every song as having them, as a scan of their sidecars does", async () => {
  const catalogue = referenceCatalogue(SMALL);
  const db = await openTestDatabase();
  seedReferenceLibrary(db, catalogue, { root: ROOT, facts: () => facts, now: NOW, lyrics: true });
  assert.equal(count(db, "tracks", "WHERE has_lyrics = 1"), SMALL.songs);
  assert.equal(count(db, "lyrics_search_index"), 0);
});

test("playlists, known videos, plays, favorites and follows reach their sizes", async () => {
  const { db, catalogue } = await seeded();
  assert.equal(count(db, "playlists"), SMALL.playlists);
  assert.equal(count(db, "playlist_items"), SMALL.playlistEntries);
  const streamed = count(db, "playlist_items", "WHERE yt_song IS NOT NULL");
  assert.ok(streamed > 0 && streamed < SMALL.playlistEntries, `${streamed} YT Music entries`);
  assert.equal(selectKnownVideos(db).length, SMALL.knownVideos);
  assert.equal(count(db, "play_events", "WHERE imported_from IS NULL"), SMALL.plays);
  assert.equal(
    count(db, "play_events", "WHERE imported_from = 'streamed-counter'"),
    catalogue.notedVideos.length,
  );
  assert.ok(count(db, "play_events", "WHERE video_id IS NOT NULL") > 0);
  assert.equal(count(db, "play_events", "WHERE ongoing = 1"), 0);
  assert.equal(count(db, "follows"), SMALL.follows);
});

test("unplayed favorites are starred and no play reaches them, the rest of the seed as it was (#2407)", () => {
  const { size: _none, ...without } = referenceCatalogue({ ...SMALL, unplayedFavorites: 0 });
  const { size: _unset, ...before } = referenceCatalogue(SMALL);
  assert.deepEqual(without, before);
  const catalogue = referenceCatalogue({ ...SMALL, unplayedFavorites: 4 });
  assert.equal(catalogue.favorites.length, SMALL.favorites);
  assert.equal(new Set(catalogue.favorites).size, SMALL.favorites);
  const played = new Set(
    catalogue.plays.flatMap((play) => (play.target.source === "library" ? [play.target.song] : [])),
  );
  const never = catalogue.favorites.filter((song) => !played.has(song));
  assert.ok(never.length >= 4, `${never.length} favorites never played`);
  for (const song of catalogue.favorites.slice(-4)) assert.equal(played.has(song), false);
  assert.equal(catalogue.plays.length, SMALL.plays);
});

test("arrived songs were added over the last 30 days and the rest 400 days ago (#2435)", async () => {
  const { size: _none, ...without } = referenceCatalogue({ ...SMALL, arrived: 0 });
  const { size: _unset, ...before } = referenceCatalogue(SMALL);
  assert.deepEqual(without, before);
  const db = await openTestDatabase();
  seedReferenceLibrary(db, referenceCatalogue({ ...SMALL, arrived: 30 }), {
    root: ROOT,
    facts: () => facts,
    now: NOW,
  });
  const lately = `WHERE path IS NOT NULL AND added_at >= ${NOW - 29 * DAY_MS}`;
  assert.equal(count(db, "tracks", lately), 30);
  assert.equal(count(db, "tracks", `WHERE added_at = ${NOW - 400 * DAY_MS}`), SMALL.songs - 30);
});

test("forgotten favorites are starred 300 days ago and no play reaches them (#2435)", async () => {
  const { size: _none, ...without } = referenceCatalogue({ ...SMALL, forgottenFavorites: 0 });
  const { size: _unset, ...before } = referenceCatalogue(SMALL);
  assert.deepEqual(without, before);
  const catalogue = referenceCatalogue({ ...SMALL, unplayedFavorites: 2, forgottenFavorites: 3 });
  assert.equal(catalogue.forgotten.length, 3);
  const played = new Set(
    catalogue.plays.flatMap((play) => (play.target.source === "library" ? [play.target.song] : [])),
  );
  for (const song of catalogue.forgotten) {
    assert.equal(played.has(song), false);
    assert.equal(catalogue.favorites.includes(song), false);
  }
  const db = await openTestDatabase();
  seedReferenceLibrary(db, catalogue, { root: ROOT, facts: () => facts, now: NOW });
  assert.equal(count(db, "song_stars"), SMALL.favorites + 3);
  assert.equal(count(db, "song_stars", `WHERE added_at = ${NOW - 300 * DAY_MS}`), 3);
});

test("dislikes are YT Music songs only known as streamed once (#2435)", async () => {
  const catalogue = referenceCatalogue({ ...SMALL, dislikes: 2 });
  const db = await openTestDatabase();
  seedReferenceLibrary(db, catalogue, { root: ROOT, facts: () => facts, now: NOW });
  assert.equal(count(db, "dislikes", "WHERE song_key LIKE 'yt:%'"), 2);
  const { db: plain } = await seeded();
  assert.equal(count(plain, "dislikes"), 0);
});

test("the latest plays come from one playlist, so From your library shows it (#2435)", async () => {
  const db = await openTestDatabase();
  seedReferenceLibrary(db, referenceCatalogue({ ...SMALL, playlistPlays: 20 }), {
    root: ROOT,
    facts: () => facts,
    now: NOW,
  });
  assert.equal(count(db, "play_events", "WHERE context_type = 'playlist'"), 20);
  const played = db.all<{ id: string }>(
    sql.raw("SELECT DISTINCT context_id AS id FROM play_events WHERE context_type = 'playlist'"),
  );
  assert.equal(played.length, 1);
  assert.equal(count(db, "playlists", `WHERE id = ${Number(played[0]!.id)}`), 1);
  const { db: plain } = await seeded();
  assert.equal(count(plain, "play_events", "WHERE context_type IS NOT NULL"), 0);
});

test("duplicates give the last songs a second file of the same recording, the rest as it was (#2436)", async () => {
  const { size: _none, ...without } = referenceCatalogue({ ...SMALL, duplicates: 0 });
  const { size: _unset, ...before } = referenceCatalogue(SMALL);
  assert.deepEqual(without, before);
  const catalogue = referenceCatalogue({ ...SMALL, duplicates: 3 });
  const { size: _size, songs, ...rest } = catalogue;
  const { songs: beforeSongs, ...beforeRest } = before;
  assert.deepEqual(rest, beforeRest);
  assert.deepEqual(songs.slice(0, SMALL.songs), beforeSongs);
  assert.equal(songs.length, SMALL.songs + 3);
  assert.equal(new Set(songs.map((song) => song.file)).size, songs.length);
  const db = await openTestDatabase();
  seedReferenceLibrary(db, catalogue, { root: ROOT, facts: () => facts, now: NOW });
  assert.equal(count(db, "tracks", "WHERE path IS NOT NULL"), SMALL.songs + 3);
  assert.equal(count(db, "albums"), SMALL.albums);
  const keys = db.all<{ n: number }>(
    sql.raw(
      "SELECT count(*) AS n FROM tracks WHERE path IS NOT NULL GROUP BY recording_key HAVING n > 1",
    ),
  );
  assert.deepEqual(
    keys.map((row) => row.n),
    [2, 2, 2],
  );
});

test("a scan reading the files' tags again settles at the seeded counts", async () => {
  const { db, catalogue } = await seeded();
  const tracks = catalogue.songs.map((song) => scannedTrack(song, ROOT, facts));
  for (let i = 0; i < tracks.length; i += 100)
    saveBatch(db, creditSplits(), tracks.slice(i, i + 100), [], [], NOW + 1, {
      linkEntries: false,
    });
  assert.equal(count(db, "tracks", "WHERE path IS NOT NULL"), SMALL.songs);
  assert.equal(count(db, "albums"), SMALL.albums);
  assert.equal(count(db, "artists"), SMALL.artists);
  assert.equal(count(db, "playlist_items"), SMALL.playlistEntries);
});

test("the fixture names an artist and a playlist the seed makes, first in their lists", async () => {
  const { db, catalogue } = await seeded();
  const fixture = referenceFixture(catalogue);
  const artists = db
    .all<{ name: string }>(sql`SELECT name FROM artists ORDER BY sort, name`)
    .map((row) => row.name);
  assert.equal(artists[0], fixture.artist);
  const playlists = catalogue.playlists.map((playlist) => playlist.name).sort();
  assert.equal(playlists[0], fixture.playlist);
});

test("the built database opens on its own with the seeded rows", async () => {
  const catalogue = referenceCatalogue(SMALL);
  const bytes = buildReferenceDatabase(catalogue, { root: ROOT, facts: () => facts, now: NOW });
  const SQL = await initSqlJs();
  const reopened = new SQL.Database(await bytes);
  const [result] = reopened.exec("SELECT count(*) FROM tracks");
  assert.equal(result?.values[0]?.[0], SMALL.songs);
  reopened.close();
});

test("each followed artist has releases checked at the seed's time, so Home shows them offline", async () => {
  const { db } = await seeded();
  const cache = readFollowReleases(db);
  assert.equal(cache.artists.length, SMALL.follows);
  for (const artist of cache.artists) {
    assert.equal(artist.releases.length, SMALL.releasesPerFollow);
    // Not due for 12 hours: Home's check asks Deezer nothing.
    assert.equal(artist.checkedAt, NOW);
  }
  const snapshot = await Effect.runPromise(
    readHomeFollowSnapshot(databaseFollowStore(db), "", NOW),
  );
  // At least one card per follow: its YT Music release, with the Library's when unplayed.
  assert.ok(
    snapshot.known.releases.length >= SMALL.follows,
    `${snapshot.known.releases.length} release cards`,
  );
  // Some release is a Library album, so the listening read has an album to look into.
  const listening = await Effect.runPromise(
    databaseFollowStore(db).followReleaseListening(cache.artists.flatMap((a) => a.releases)),
  );
  assert.ok(listening.releases.some((r) => typeof r.libraryAlbumId === "number"));
});

test("a saved queue of the seed's audible songs waits paused, for a run to play", async () => {
  const { db, catalogue } = await seeded();
  assert.equal(catalogue.queue.length, SMALL.queue);
  for (const index of catalogue.queue) assert.equal(catalogue.songs[index]!.audible, true);
  assert.equal(catalogue.songs.filter((song) => song.audible).length, SMALL.queue);
  const saved = loadPlayback(db);
  assert.ok(saved !== null);
  assert.equal(saved.positionMs, 0);
  const state = savedQueueState(saved.parts);
  assert.ok(state !== null);
  assert.equal(state.index, 0);
  const paths = db.all<{ id: number; path: string }>(sql`SELECT id, path FROM tracks`);
  const pathOf = new Map(paths.map((row) => [String(row.id), row.path]));
  assert.deepEqual(
    state.entries.map((entry) => pathOf.get(entry.trackId)),
    catalogue.queue.map((index) => `${ROOT}/${catalogue.songs[index]!.file}`),
  );
});
