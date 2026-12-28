import { coverKeys, type CoverIdentity } from "@wave/core";
import { sql } from "drizzle-orm";
import type { LibraryDatabase } from "./database.ts";
import { playlistItems, videoIdIn } from "./schema.ts";

export function readArtwork(tx: LibraryDatabase, since: number) {
  const songs = tx.all<
    CoverIdentity & { id: number; url: string | null; hash: string | null; video: string | null }
  >(sql`
      WITH kept(id) AS (
        SELECT song_id FROM song_files UNION SELECT song_id FROM song_stars WHERE deleted=0
        UNION SELECT song_id FROM playlist_items WHERE deleted=0
        UNION SELECT song_id FROM play_events WHERE counted=1 AND started_at >= ${since}
      )
      SELECT s.id,s.artwork_hash AS hash,s.title,s.artist,s.album,s.artwork_url AS url,a.alias AS video
      FROM kept JOIN songs s ON s.id=kept.id
      LEFT JOIN song_aliases a ON a.song_id=s.id AND a.alias >= 'v:' AND a.alias < 'v;'`);
  const entries = tx.all<{ video: string | null; url: string | null }>(sql`
      SELECT ${videoIdIn(playlistItems.ytSong)} AS video,
        CASE WHEN json_valid(yt_song) THEN json_extract(yt_song,'$.artworkUrl') END AS url
      FROM playlist_items WHERE deleted=0 AND yt_song IS NOT NULL`);
  const queue = tx.all<{ path: string | null }>(
    sql`SELECT json_extract(details,'$.artworkPath') AS path FROM queue_songs`,
  );
  const photos = tx.all<{
    path: string;
  }>(sql`SELECT path FROM artist_photos WHERE path IS NOT NULL AND
      (checked_at >= ${since} OR artist_key IN (SELECT key FROM artists))`);
  const hashes = tx.all<{
    hash: string;
  }>(sql`SELECT artwork_hash AS hash FROM tracks WHERE artwork_hash IS NOT NULL
      UNION SELECT artwork_hash FROM artists WHERE artwork_hash IS NOT NULL
      UNION SELECT artwork_hash FROM albums WHERE artwork_hash IS NOT NULL`);
  return { songs, entries, photos, hashes, queue };
}

export function* artworkSteps({
  songs,
  entries,
  photos,
  hashes,
  queue,
}: ReturnType<typeof readArtwork>) {
  const kept = new Set<string>();
  const keys = new Set<string>();
  for (const row of hashes) {
    kept.add(row.hash);
    yield;
  }
  for (const song of songs) {
    if (song.hash) kept.add(song.hash);
    keys.add("v:song:" + song.id);
    if (song.video) keys.add(song.video);
    for (const key of coverKeys(song, song.url ?? undefined)) keys.add(key);
    yield;
  }
  for (const { video, url } of entries) {
    if (video) keys.add("v:" + video);
    if (url) keys.add("u:" + url);
    yield;
  }
  return {
    keys,
    hashes: kept,
    queue: queue.map((row) => row.path),
    photos: photos.map((row) => row.path),
  };
}

export function forgetArtwork(db: LibraryDatabase, covers: string[], since: number) {
  db.transaction((tx) => {
    if (covers.length)
      tx.run(
        sql`DELETE FROM artwork WHERE hash IN (SELECT value FROM json_each(${JSON.stringify(covers)}))`,
      );
    tx.run(
      sql`DELETE FROM artist_photos WHERE checked_at < ${since} AND artist_key NOT IN (SELECT key FROM artists)`,
    );
  });
}
