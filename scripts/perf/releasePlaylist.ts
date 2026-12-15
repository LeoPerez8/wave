// node scripts/perf/releasePlaylist.ts <seed wave.db> <new directory>
// The same pre-migration input for a KV baseline and a build that migrates answers (#2249).
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  PLAYLIST_SONG_SORT_BUCKETS,
  releaseAnswerKey,
  storedPlaylistSongSort,
  storedSyncedBucket,
  syncedBucket,
} from "../../packages/core/src/index.ts";
import { RELEASE_PLAYLIST } from "./scenarios.ts";
import { answeredTourSql } from "./seedFiles.ts";

const COUNT = 1000;

/** Leave the reference Library untouched. Include writes in its WAL in the copy. */
export async function buildReleasePlaylist(source: string, directory: string) {
  const original = new DatabaseSync(source, { readOnly: true });
  const copy = join(directory, "wave.db");
  try {
    mkdirSync(directory);
    await backup(original, copy);
  } finally {
    original.close();
  }
  const db = new DatabaseSync(copy);
  try {
    const archive = db.prepare("SELECT id, sync_id FROM playlists WHERE name='Archive'").get();
    if (!archive || typeof archive.sync_id !== "string")
      throw new Error("Expected the Archive seed");
    const entries = db
      .prepare(
        `SELECT i.id, t.title, t.artist_credit AS artist
      FROM playlist_items i JOIN tracks t ON t.id=i.track_id
      WHERE i.playlist_id=? AND i.deleted=0 AND t.release_date IS NULL
      ORDER BY i.order_key, i.id LIMIT ?`,
      )
      .all(archive.id!, COUNT);
    const keys = entries.map(({ title, artist }) =>
      releaseAnswerKey({ title: String(title), artist: String(artist) }),
    );
    if (new Set(keys).size !== COUNT)
      throw new Error("Expected 1,000 distinct undated Library songs");
    const settings = join(directory, "ExpoSQLiteStorage");
    const kv = new DatabaseSync(settings);
    try {
      kv.exec(answeredTourSql);
    } finally {
      kv.close();
    }
    db.prepare("ATTACH DATABASE ? AS settings").run(settings);
    db.exec("BEGIN");
    db.prepare("UPDATE playlists SET name=? WHERE id=?").run(RELEASE_PLAYLIST, archive.id!);
    db.prepare(
      "DELETE FROM playlist_items WHERE playlist_id=? AND id NOT IN (SELECT value FROM json_each(?))",
    ).run(archive.id!, JSON.stringify(entries.map(({ id }) => id)));
    const put = db.prepare("INSERT INTO settings.storage(key,value) VALUES(?,?)");
    const bucket = syncedBucket(archive.sync_id, PLAYLIST_SONG_SORT_BUCKETS);
    put.run(
      "settings.playlistSongs." + bucket,
      storedSyncedBucket({
        [archive.sync_id]: storedPlaylistSongSort({ key: "releaseDate", descending: false })!,
      }),
    );
    put.run("releaseDates.notice", "true");
    // The oldest song is last in Custom order. All answers override the files' ordinary Year.
    for (const [i, key] of keys.entries()) {
      const date = new Date(Date.UTC(1999, 0, COUNT - i)).toISOString().slice(0, 10);
      put.run(
        "releaseDates.answer." + key,
        JSON.stringify({ "": { source: "first-release", date, retryAt: null } }),
      );
    }
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , source, output] = process.argv;
  if (!source || !output)
    throw new Error("Expected a reference database and a new output directory");
  await buildReleasePlaylist(source, output);
}
