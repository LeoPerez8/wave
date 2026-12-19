/**
 * The artists and albums of deleted songs that their kept credits lost, recovered once by the
 * migration that keeps them from now on (`0085_left_credits`, #2449). Before it, deleting an
 * artist's or album's last songs (to download them again, say) dropped the deleted songs'
 * `deleted_track_artists` links to the artist and left their plays' `album_id` naming an album
 * that was gone, so those plays counted for no one, even once the artist or album was back.
 */
import { creditSplitter, identityKey } from "@wave/core";
import { sql } from "drizzle-orm";
import type { LibraryDatabase } from "./database.ts";

/** Each deleted song's latest play, for those [where] picks (a condition on the play `p`). */
const deletedSongs = <Row>(db: LibraryDatabase, columns: string, where: string): Row[] =>
  db.all<Row>(
    sql.raw(`SELECT p.track_id AS "track", ${columns}, max(p.started_at) AS "latest"
    FROM play_events AS p
    WHERE p.track_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM tracks WHERE id = p.track_id)
      AND ${where}
    GROUP BY p.track_id`),
  );

/**
 * Gives each deleted song left with no artist the artists its latest play's snapshot credits,
 * split by the Library's artists as a pulled play is: to the artist in the Library with each
 * one's key, else into `left_artist_credits` until an artist with that key comes. A song
 * whose plays kept no credit (from before Wave kept snapshots) stays without.
 */
const recoverArtists = (db: LibraryDatabase): void => {
  const songs = deletedSongs<{ track: number; credit: string }>(
    db,
    `json_extract(p.snapshot, '$.artist') AS "credit"`,
    `json_extract(p.snapshot, '$.artist') <> ''
      AND NOT EXISTS (SELECT 1 FROM deleted_track_artists WHERE track_id = p.track_id)
      AND NOT EXISTS (SELECT 1 FROM left_artist_credits WHERE track_id = p.track_id)`,
  );
  if (songs.length === 0) return;
  const split = creditSplitter(
    db.all<{ name: string }>(sql`SELECT name AS "name" FROM artists`).map((row) => row.name),
  );
  for (const { track, credit } of songs) {
    const keys = [...new Set(split(credit).map(identityKey))];
    keys.forEach((key, position) =>
      db.run(sql`INSERT OR IGNORE INTO left_artist_credits (track_id, position, artist_key)
        VALUES (${track}, ${position}, ${key})`),
    );
  }
  db.run(sql`INSERT OR IGNORE INTO deleted_track_artists (track_id, artist_id, position)
    SELECT l.track_id, a.id, l.position FROM left_artist_credits AS l
    JOIN artists AS a ON a.key = l.artist_key`);
  db.run(sql`DELETE FROM left_artist_credits WHERE artist_key IN (SELECT key FROM artists)`);
};

/** The album key (Core's `albumKey`) a recording key (Core's `recordingKey`) starts with. */
const albumKeyOf = (recordingKey: string): string =>
  recordingKey.split("\u001f").slice(0, 2).join("\u001f");

/**
 * Points each deleted song's plays whose album is gone at the album in the Library with the
 * album key its latest play's recording key starts with; with none, keeps the gone album in
 * `left_albums` for the album that comes back with that key. Plays without a recording key
 * (songs deleted before Wave kept it) stay as they are.
 */
const recoverAlbums = (db: LibraryDatabase): void => {
  const songs = deletedSongs<{ track: number; album: number | null; recording: string }>(
    db,
    `p.album_id AS "album", p.recording_key AS "recording"`,
    `p.recording_key IS NOT NULL
      AND (p.album_id IS NULL OR NOT EXISTS (SELECT 1 FROM albums WHERE id = p.album_id))`,
  );
  for (const { track, album, recording } of songs) {
    const key = albumKeyOf(recording);
    const back = db.all<{ id: number }>(sql`SELECT id AS "id" FROM albums WHERE key = ${key}`)[0];
    if (back !== undefined)
      db.run(sql`UPDATE play_events SET album_id = ${back.id}
        WHERE track_id = ${track} AND album_id IS ${album}`);
    else if (album !== null)
      db.run(sql`INSERT OR IGNORE INTO left_albums (id, key) VALUES (${album}, ${key})`);
  }
};

/** Recovers the deleted songs' lost artists and albums (`0085_left_credits`). */
export const recoverLeftCredits = (db: LibraryDatabase): void => {
  recoverArtists(db);
  recoverAlbums(db);
};
