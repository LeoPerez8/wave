import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { sql } from "drizzle-orm";
import { createPlaylist } from "./playlists.ts";
import {
  addMissingSong,
  addTrack,
  closeTestDatabase,
  openTestDatabase,
  reopenTestDatabase,
  star,
  type TestDatabase,
} from "./testDatabase.ts";

test("the shared Android and desktop Library survives two upgrades and detects losses", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "wave-upgrade-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  let db = await openTestDatabase({ through: "0090_release_deezer_ids" });
  t.after(() => closeTestDatabase(db));
  const id = addTrack(db, {
    title: "Download",
    album: "Disk",
    artist: "Band",
    artworkHash: "cover",
    hasLyrics: true,
    addedAt: 1000,
  });
  const local = addTrack(db, { title: "Local", album: "Disk", artist: "Band" });
  addMissingSong(db, { title: "Missing" });
  db.run(sql`UPDATE tracks SET video_id='yt-track',modified_at=1000 WHERE id=${id}`);
  star(db, id, 1001);
  createPlaylist(db, "Drive", [{ source: "library", trackId: id }], 1002);
  const play = sql`INSERT INTO play_events (track_id,started_at,listened_ms,duration_ms,end_reason,counted,source)
VALUES (${id},1003,180000,180000,'completed',1,'phone')`;
  db.run(play);
  for (const name of ["Download.mp3", "Local.mp3", "Download.lrc", "cover.png"])
    writeFileSync(join(folder, name), name);
  db.run(
    sql`INSERT INTO preference_changes(key,changed_at,phone_id) VALUES ('settings.bestQuality',1,'old'),('settings.bestQuality.pulled',2,'old'),('settings.downloadWifiOnly',3,'old')`,
  );
  const before = profile(db, folder);
  for (let i = 0; i < 2; i++) {
    db = await reopenTestDatabase(db);
    assert.deepEqual(
      db.all<{ key: string }>(sql`SELECT key FROM preference_changes`).map((row) => row.key),
      ["settings.downloadWifiOnly"],
    );
    assert.deepEqual(profile(db, folder), before);
  }
  db.run(sql`UPDATE playlist_items SET track_id=${local}`);
  assert.notDeepEqual(profile(db, folder), before);
  db.run(sql`UPDATE playlist_items SET track_id=${id}`);
  assert.deepEqual(profile(db, folder), before);
  db.run(play);
  assert.notDeepEqual(profile(db, folder), before);
  rmSync(join(folder, "Download.mp3"));
  assert.throws(() => profile(db, folder), { code: "ENOENT" });
});

function profile(db: TestDatabase, folder: string) {
  return {
    tracks: db.all(
      sql`SELECT id,path,title,artist_id,album_id,artwork_hash,has_lyrics,added_at FROM tracks ORDER BY id`,
    ),
    downloads: db.all(
      sql`SELECT id,video_id,min(added_at,modified_at) AS downloadedAt FROM tracks WHERE video_id IS NOT NULL AND path IS NOT NULL`,
    ),
    art: db.all(sql`SELECT * FROM artwork`),
    stars: db.all(sql`SELECT * FROM song_stars`),
    playlists: db.all(sql`SELECT * FROM playlists`),
    entries: db.all(sql`SELECT * FROM playlist_items`),
    events: db.all(sql`SELECT * FROM play_events ORDER BY id`),
    counts: db.all(sql`SELECT track_id,sum(counted) FROM play_events GROUP BY track_id`),
    files: ["Download.mp3", "Local.mp3", "Download.lrc", "cover.png"].map((name) => [
      name,
      createHash("sha256")
        .update(readFileSync(join(folder, name)))
        .digest("hex"),
    ]),
  };
}
