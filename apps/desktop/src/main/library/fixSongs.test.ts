import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { sql } from "drizzle-orm";
import { createLookups } from "@wave/client/downloads/lookups";
import { openTestDatabase } from "@wave/client/testing";
import type { FoundTags, SongLookup } from "@wave/core";
import type { SongTags } from "../../shared/tags.ts";
import { fixSongs, type FixSongsPorts, type WriteSong } from "./fixSongs.ts";
import { createScanner } from "./scanner.ts";
import { songFacts } from "./songActions.ts";

const FOUND: FoundTags = {
  lyrics: { text: "[00:01.00]Pink moon is on its way", synced: true },
  genre: null,
  trackNumber: 1,
  discNumber: 1,
  year: 1972,
  explicit: "clean",
  coverUrl: "https://cdn-images.dzcdn.net/images/cover/pink-moon/1000x1000.jpg",
};

test("Fix Songs looks up what a song lacks, writes it into the file and the Library rereads it", async () => {
  const folder = await mkdtemp(join(tmpdir(), "wave-fix-"));
  const music = join(folder, "Music");
  await mkdir(music);
  await writeFile(join(music, "Pink Moon.mp3"), "music");
  await writeFile(join(music, "Complete.mp3"), "music");
  const file = new Map<string, Partial<SongTags>>();
  const tagsOf = (path: string): Partial<SongTags> =>
    file.get(path) ??
    (path.endsWith("Complete.mp3")
      ? {
          title: "Place to Be",
          isrc: "USRC17607839",
          artist: "Nick Drake",
          album: "Pink Moon",
          genre: "Folk",
          trackNumber: "4",
          year: "1972",
          advisory: "0",
          lyrics: "And now I'm darker than the deepest sea",
          durationMs: 163000,
          artworkBase64: "cover",
        }
      : { title: "Pink Moon", artist: "Nick Drake", album: "Pink Moon", durationMs: 124000 });
  const db = await openTestDatabase();
  const scanner = createScanner({
    db,
    platform: process.platform,
    musicFolder: music,
    readTags: async (path) => tagsOf(path),
    cacheArtwork: async () => {
      db.run(sql`INSERT OR IGNORE INTO artwork (hash, path, thumb_path, palette)
        VALUES ('pink-moon', '/covers/pink-moon.jpg', '/covers/pink-moon.thumb.jpg', '{}')`);
      return "pink-moon";
    },
  });
  const asked: SongLookup[] = [];
  const requested: string[] = [];
  const written: Parameters<WriteSong>[0][] = [];
  try {
    await scanner.refresh();
    const ids = scanner.songs(0, 20).items.map((song) => song.id);
    assert.equal(songFacts(db, ids).find((song) => song.title === "Place to Be")?.fixable, true);
    const result = await fixSongs(
      {
        db,
        sound: (paths) => requested.push(...paths),
        lookUp: async (song, _has, genre) => {
          asked.push(song);
          return { ...FOUND, genre: genre?.ok ? genre.value : null };
        },
        genreOf: async (path) => {
          assert.match(path, /Pink Moon/);
          return { ok: true, value: "Folk" };
        },
        writeSong: async (params) => {
          written.push(params);
          file.set(params.path, {
            ...tagsOf(params.path),
            genre: params.genre,
            trackNumber: String(params.trackNumber),
            year: String(params.year),
            advisory: String(params.advisory),
            lyrics: "Saw it written and I saw it say",
          });
          return {
            lyrics: "tags",
            genre: "tags",
            trackNumber: "tags",
            year: "tags",
            explicit: "tags",
          };
        },
        reimport: (path) => scanner.importFile(path),
        minMs: 0,
      },
      ids,
    );
    assert.deepEqual(requested.map((path) => path.split("/").at(-1)).sort(), [
      "Complete.mp3",
      "Pink Moon.mp3",
    ]);
    assert.deepEqual(asked, [
      { title: "Pink Moon", artist: "Nick Drake", album: "Pink Moon", durationMs: 124000 },
    ]);
    assert.equal(written.length, 1);
    assert.equal(written[0]!.lyrics, "[00:01.00]Pink moon is on its way");
    assert.equal(written[0]!.advisory, 0);
    // Pink Moon has no cover; the complete song keeps its own and is skipped.
    assert.equal(written[0]!.coverUrl, FOUND.coverUrl);
    assert.equal(result.skipped, 1);
    assert.deepEqual(
      result.results.map((r) => [r.title, r.outcome.kind]),
      [["Pink Moon", "updated"]],
    );
    assert.deepEqual(
      db.all(
        sql`SELECT g.name AS genre, t.has_lyrics AS hasLyrics, t.year, t.explicit FROM tracks t
          JOIN genres g ON g.id = t.genre_id WHERE t.title = 'Pink Moon'`,
      ),
      [{ genre: "Folk", hasLyrics: 1, year: 1972, explicit: "clean" }],
    );
  } finally {
    scanner.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});

test("Fix Songs stops when LRCLIB and Deezer can't be reached", async () => {
  const folder = await mkdtemp(join(tmpdir(), "wave-fix-off-"));
  const music = join(folder, "Music");
  await mkdir(music);
  for (const name of ["A", "B", "C", "D", "E"])
    await writeFile(join(music, `${name}.mp3`), "music");
  const db = await openTestDatabase();
  const scanner = createScanner({
    db,
    platform: process.platform,
    musicFolder: music,
    readTags: async (path) => ({
      title: path.slice(-5, -4),
      artist: "Nick Drake",
      durationMs: 1000,
    }),
  });
  try {
    await scanner.refresh();
    const ids = scanner.songs(0, 20).items.map((song) => song.id);
    const result = await fixSongs(
      {
        db,
        lookUp: async () => null,
        genreOf: async () => ({ ok: true, value: null }),
        writeSong: async () => assert.fail("nothing found, nothing written"),
        reimport: async () => {},
        minMs: 0,
      },
      ids,
    );
    assert.equal(result.results.length, 3);
    assert.deepEqual(result.stop, { stopped: "unreachable", left: 2 });
  } finally {
    scanner.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});

test("Fix Songs stops as unreachable when the songs lack only a genre and no source answers", async () => {
  const folder = await mkdtemp(join(tmpdir(), "wave-fix-genre-"));
  const music = join(folder, "Music");
  await mkdir(music);
  for (const name of ["A", "B", "C", "D", "E"])
    await writeFile(join(music, `${name}.mp3`), "music");
  const db = await openTestDatabase();
  const scanner = createScanner({
    db,
    platform: process.platform,
    musicFolder: music,
    readTags: async (path) => ({
      title: path.slice(-5, -4),
      artist: "Nick Drake",
      album: "Pink Moon",
      durationMs: 1000,
      trackNumber: "1",
      year: "1972",
      advisory: "0",
      lyrics: "Pink moon is on its way",
      artworkBase64: "cover",
    }),
    cacheArtwork: async () => {
      db.run(sql`INSERT OR IGNORE INTO artwork (hash, path, thumb_path, palette)
        VALUES ('pink-moon', '/covers/pink-moon.jpg', '/covers/pink-moon.thumb.jpg', '{}')`);
      return "pink-moon";
    },
  });
  const { lookUp } = createLookups(async () => assert.fail("nothing but the genre is missing"));
  const run = (genreOf: FixSongsPorts["genreOf"]) =>
    fixSongs(
      {
        db,
        lookUp,
        genreOf,
        writeSong: async () => assert.fail("nothing found, nothing written"),
        reimport: async () => {},
        minMs: 0,
      },
      scanner.songs(0, 20).items.map((song) => song.id),
    );
  try {
    await scanner.refresh();
    const down = await run(async () => ({ ok: false }));
    assert.deepEqual(down.stop, { stopped: "unreachable", left: 2 });
    const none = await run(async () => ({ ok: true, value: null }));
    assert.equal(none.stop, undefined);
    assert.deepEqual(
      new Set(none.results.map((result) => result.outcome.kind)),
      new Set(["notFound"]),
    );
  } finally {
    scanner.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});

test("Fix Songs tells its progress and stops when cancelled, counting the songs left", async () => {
  const folder = await mkdtemp(join(tmpdir(), "wave-fix-cancel-"));
  const music = join(folder, "Music");
  await mkdir(music);
  for (const name of ["A", "B", "C", "D"]) await writeFile(join(music, `${name}.mp3`), "music");
  const db = await openTestDatabase();
  const scanner = createScanner({
    db,
    platform: process.platform,
    musicFolder: music,
    readTags: async (path) => ({
      title: path.slice(-5, -4),
      artist: "Nick Drake",
      durationMs: 1000,
    }),
  });
  const controller = new AbortController();
  const progress: [number, number][] = [];
  try {
    await scanner.refresh();
    const ids = scanner.songs(0, 20).items.map((song) => song.id);
    const result = await fixSongs(
      {
        db,
        genreOf: async () => ({ ok: true, value: null }),
        lookUp: async () => {
          if (progress.length === 3) controller.abort();
          return {
            ...FOUND,
            lyrics: null,
            genre: null,
            trackNumber: null,
            year: null,
            explicit: "unknown",
          };
        },
        writeSong: async () => assert.fail("nothing found, nothing written"),
        reimport: async () => {},
        minMs: 0,
      },
      ids,
      { signal: controller.signal, progress: (done, total) => progress.push([done, total]) },
    );
    assert.deepEqual(progress, [
      [0, 4],
      [1, 4],
      [2, 4],
      [3, 4],
    ]);
    assert.equal(result.results.length, 3);
    assert.deepEqual(result.stop, { stopped: "cancelled", left: 1 });
  } finally {
    scanner.dispose();
    await rm(folder, { recursive: true, force: true });
  }
});
