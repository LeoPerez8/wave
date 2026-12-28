import { coverKeys, type CoverIdentity } from "@wave/core";
import { sql } from "drizzle-orm";
import type { LibraryDatabase } from "./database.ts";
import { playlistItems, videoIdIn } from "./schema.ts";

/** Take the live references together. Never unlink a file on a partial read. */
export function artworkReferences(db: LibraryDatabase, since: number) {
  return db.transaction((tx) => {
    const keys = new Set<string>();
    const songs = tx.all<
      CoverIdentity & { id: number; url: string | null; video: string | null }
    >(sql`
      WITH kept(id) AS (
        SELECT song_id FROM song_files UNION SELECT song_id FROM song_stars WHERE deleted=0
        UNION SELECT song_id FROM playlist_items WHERE deleted=0
        UNION SELECT song_id FROM play_events WHERE counted=1 AND started_at >= ${since}
      )
      SELECT s.id,s.title,s.artist,s.album,s.artwork_url AS url,a.alias AS video
      FROM kept JOIN songs s ON s.id=kept.id
      LEFT JOIN song_aliases a ON a.song_id=s.id AND a.alias >= 'v:' AND a.alias < 'v;'`);
    for (const song of songs) {
      keys.add("v:song:" + song.id);
      if (song.video) keys.add(song.video);
      for (const key of coverKeys(song, song.url ?? undefined)) keys.add(key);
    }
    for (const { video, url } of tx.all<{ video: string | null; url: string | null }>(sql`
      SELECT ${videoIdIn(playlistItems.ytSong)} AS video,
        CASE WHEN json_valid(yt_song) THEN json_extract(yt_song,'$.artworkUrl') END AS url
      FROM playlist_items WHERE deleted=0 AND yt_song IS NOT NULL`)) {
      if (video) keys.add("v:" + video);
      if (url) keys.add("u:" + url);
    }
    const queue = tx.all<{ path: string | null }>(
      sql`SELECT json_extract(details,'$.artworkPath') AS path FROM queue_songs`,
    );
    tx.run(sql`DELETE FROM artist_photos WHERE checked_at < ${since}
      AND artist_key NOT IN (SELECT key FROM artists)`);
    const photos = tx.all<{ path: string }>(
      sql`SELECT path FROM artist_photos WHERE path IS NOT NULL`,
    );
    tx.run(sql`DELETE FROM artwork WHERE hash NOT IN (
      SELECT artwork_hash FROM tracks WHERE artwork_hash IS NOT NULL
      UNION SELECT artwork_hash FROM artists WHERE artwork_hash IS NOT NULL
      UNION SELECT artwork_hash FROM albums WHERE artwork_hash IS NOT NULL
      UNION SELECT artwork_hash FROM songs WHERE artwork_hash IS NOT NULL)`);
    const hashes = tx.all<{ hash: string }>(sql`SELECT hash FROM artwork`);
    return {
      keys,
      hashes: new Set(hashes.map((row) => row.hash)),
      queue: queue.map((row) => row.path),
      photos: photos.map((row) => row.path),
    };
  });
}
