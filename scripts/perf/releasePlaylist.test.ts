import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

import {
  PLAYLIST_SONG_SORT_BUCKETS,
  readPlaylistSongSorts,
  readReleaseAnswers,
  releaseAnswerKey,
  syncedBucket,
} from "../../packages/core/src/index.ts";
import { buildReleasePlaylist } from "./releasePlaylist.ts";

test("a copy of the seed opens a 1,000-song playlist by cached date on old and new builds", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wave-dates-"));
  const source = join(dir, "original.db");
  const output = join(dir, "dated");
  const seed = new DatabaseSync(source);
  try {
    seed.exec(`
      CREATE TABLE playlists(id INTEGER PRIMARY KEY, sync_id TEXT, name TEXT);
      CREATE TABLE tracks(id INTEGER PRIMARY KEY, title TEXT, artist_credit TEXT, release_date TEXT);
      CREATE TABLE playlist_items(id INTEGER PRIMARY KEY, playlist_id INTEGER, track_id INTEGER, deleted INTEGER, order_key INTEGER);
      INSERT INTO playlists VALUES (1, 'sync-1', 'Archive'), (2, 'sync-2', 'Backroads');
      WITH RECURSIVE seq(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM seq WHERE i<1002)
      INSERT INTO tracks SELECT i, 'Title ' || i, 'Artist', NULL FROM seq;
      INSERT INTO playlist_items SELECT id, 1, id, 0, id FROM tracks;
      INSERT INTO playlist_items VALUES (1003, 2, 1, 0, 1);
    `);
    await buildReleasePlaylist(source, output);
    assert.equal(seed.prepare("SELECT name FROM playlists WHERE id=1").get()?.name, "Archive");
    const db = new DatabaseSync(join(output, "wave.db"), { readOnly: true });
    const kv = new DatabaseSync(join(output, "ExpoSQLiteStorage"), { readOnly: true });
    try {
      assert.equal(
        db.prepare("SELECT name FROM playlists WHERE id=1").get()?.name,
        "A Date Archive",
      );
      assert.equal(
        db.prepare("SELECT COUNT(*) n FROM playlist_items WHERE playlist_id=1").get()?.n,
        1000,
      );
      assert.equal(
        db.prepare("SELECT COUNT(*) n FROM playlist_items WHERE playlist_id=2").get()?.n,
        1,
      );
      const value = (key: string) =>
        String(kv.prepare("SELECT value FROM storage WHERE key=?").get(key)?.value);
      const bucket = syncedBucket("sync-1", PLAYLIST_SONG_SORT_BUCKETS);
      assert.equal(
        readPlaylistSongSorts(value("settings.playlistSongs." + bucket))["sync-1"],
        "releaseDate",
      );
      const date = (title: string) =>
        readReleaseAnswers(
          value("releaseDates.answer." + releaseAnswerKey({ title, artist: "Artist" })),
        )[""]?.date;
      assert.ok(date("Title 1000")! < date("Title 1")!);
      assert.equal(
        kv.prepare("SELECT count(*) n FROM storage WHERE key LIKE 'releaseDates.answer.%'").get()
          ?.n,
        1000,
      );
    } finally {
      db.close();
      kv.close();
    }
  } finally {
    seed.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
