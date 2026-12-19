/**
 * Migration `0086_songs` (#2468, #2470): plays point at songs (`songs.ts`). It makes the song
 * tables and `play_events.song_id`, and its step (`buildSongs`) links every Library file and
 * play once, in bounded time. It removes #2465's patches (`left_artist_credits`, `left_albums`,
 * their triggers, `deleted_track_artists`): a deleted file's plays keep their credit through
 * their song.
 *
 * Until the readers read songs (#2471), `deleted_track_artists` stays as a view over the
 * songs of deleted files (`song_files`) and their artists (`song_artists`) by artist key, so an
 * artist that leaves the Library and comes back gets the plays back by itself; a trigger owes
 * the kept totals of those files when it does. An album that comes back takes the plays of
 * deleted files whose song is on it (`song_album_back`), as `restore_album` did.
 */
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { linkSongs } from "./songs.ts";

/** Kept totals: the songs [where] picks owe their credits (as `keptTotalsMigration.ts`'s `owe`). */
const owe = (where: string) => `UPDATE played_songs SET state = 1 WHERE +state = 2 AND (${where});`;

export const mSongs = `
CREATE TABLE \`songs\` (
	\`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	\`credit_source\` text NOT NULL,
	\`title\` text NOT NULL,
	\`artist\` text NOT NULL,
	\`album\` text,
	\`album_artist\` text,
	\`album_key\` text,
	\`duration_ms\` integer,
	\`artwork_hash\` text,
	\`artwork_url\` text
);
--> statement-breakpoint
CREATE INDEX \`songs_album_key_idx\` ON \`songs\` (\`album_key\`) WHERE \`album_key\` IS NOT NULL;
--> statement-breakpoint
CREATE TABLE \`song_aliases\` (
	\`alias\` text NOT NULL,
	\`song_id\` integer NOT NULL,
	PRIMARY KEY(\`alias\`, \`song_id\`)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX \`song_aliases_song_idx\` ON \`song_aliases\` (\`song_id\`);
--> statement-breakpoint
CREATE TABLE \`song_artists\` (
	\`song_id\` integer NOT NULL,
	\`position\` integer NOT NULL,
	\`artist_key\` text NOT NULL,
	\`name\` text NOT NULL,
	PRIMARY KEY(\`song_id\`, \`position\`)
);
--> statement-breakpoint
CREATE INDEX \`song_artists_key_idx\` ON \`song_artists\` (\`artist_key\`);
--> statement-breakpoint
CREATE TABLE \`song_files\` (
	\`track_id\` integer PRIMARY KEY NOT NULL,
	\`song_id\` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX \`song_files_song_idx\` ON \`song_files\` (\`song_id\`);
--> statement-breakpoint
ALTER TABLE \`play_events\` ADD \`song_id\` integer;
--> statement-breakpoint
CREATE INDEX \`play_events_song_idx\` ON \`play_events\` (\`song_id\`);
--> statement-breakpoint
CREATE TABLE song_migration_credits AS
  SELECT d.track_id AS track_id, d.position AS position, a.key AS artist_key, a.name AS name
  FROM deleted_track_artists AS d JOIN artists AS a ON a.id = d.artist_id
  UNION ALL SELECT track_id, position, artist_key, artist_key FROM left_artist_credits;
--> statement-breakpoint
CREATE TABLE song_migration_albums AS SELECT id, key FROM left_albums;
--> statement-breakpoint
DROP TRIGGER park_artist_credits;
--> statement-breakpoint
DROP TRIGGER restore_artist_credits;
--> statement-breakpoint
DROP TRIGGER park_album;
--> statement-breakpoint
DROP TRIGGER restore_album;
--> statement-breakpoint
DROP TRIGGER kept_deleted_artist_insert;
--> statement-breakpoint
DROP TRIGGER kept_deleted_artist_delete;
--> statement-breakpoint
DROP TABLE left_artist_credits;
--> statement-breakpoint
DROP TABLE left_albums;
--> statement-breakpoint
DROP TABLE deleted_track_artists;
--> statement-breakpoint
CREATE VIEW deleted_track_artists AS
SELECT f.track_id AS track_id, a.id AS artist_id, c.position AS position
FROM song_files AS f
JOIN song_artists AS c ON c.song_id = f.song_id
JOIN artists AS a ON a.key = c.artist_key
WHERE NOT EXISTS (SELECT 1 FROM tracks AS t WHERE t.id = f.track_id);
--> statement-breakpoint
CREATE TRIGGER song_file_gone AFTER DELETE ON tracks BEGIN
  DELETE FROM song_aliases WHERE alias = 't:' || old.id;
  DELETE FROM song_files WHERE track_id = old.id
    AND NOT EXISTS (SELECT 1 FROM play_events WHERE track_id = old.id);
END;
--> statement-breakpoint
CREATE TRIGGER play_song_insert AFTER INSERT ON play_events
WHEN new.song_id IS NULL AND new.track_id IS NOT NULL BEGIN
  UPDATE play_events SET song_id = (SELECT song_id FROM song_files WHERE track_id = new.track_id)
    WHERE id = new.id;
END;
--> statement-breakpoint
CREATE TRIGGER play_song_track AFTER UPDATE OF track_id ON play_events
WHEN new.track_id IS NOT NULL AND new.track_id IS NOT old.track_id
  AND EXISTS (SELECT 1 FROM song_files WHERE track_id = new.track_id) BEGIN
  UPDATE play_events SET song_id = (SELECT song_id FROM song_files WHERE track_id = new.track_id)
    WHERE id = new.id;
END;
--> statement-breakpoint
CREATE TRIGGER song_file_plays_insert AFTER INSERT ON song_files BEGIN
  UPDATE play_events SET song_id = new.song_id
    WHERE track_id = new.track_id AND song_id IS NOT new.song_id;
END;
--> statement-breakpoint
CREATE TRIGGER song_file_plays_update AFTER UPDATE OF song_id ON song_files
WHEN new.song_id IS NOT old.song_id BEGIN
  UPDATE play_events SET song_id = new.song_id
    WHERE track_id = new.track_id AND song_id IS NOT new.song_id;
END;
--> statement-breakpoint
CREATE TRIGGER song_album_back AFTER INSERT ON albums
WHEN EXISTS (SELECT 1 FROM songs WHERE album_key = new.key) BEGIN
  UPDATE play_events SET album_id = new.id
    WHERE song_id IN (SELECT id FROM songs WHERE album_key = new.key)
      AND album_id IS NOT NULL AND album_id IS NOT new.id;
END;
--> statement-breakpoint
CREATE TRIGGER song_artist_back AFTER INSERT ON artists
WHEN EXISTS (SELECT 1 FROM song_artists WHERE artist_key = new.key) BEGIN
  ${owe(`song IN (SELECT 't:' || f.track_id FROM song_artists AS c
    JOIN song_files AS f ON f.song_id = c.song_id WHERE c.artist_key = new.key)`)}
END;
`;

/**
 * The step of `0086_songs`: links every file and play (`linkSongs`), deleted files' plays
 * keeping the artists and albums #2465 kept for them, staged by the migration's statements.
 */
export const buildSongs = (db: LibraryDatabase): void => {
  const artists = new Map<number, { key: string; name: string }[]>();
  for (const row of db.all<{ track: number; key: string; name: string }>(
    sql`SELECT track_id AS "track", artist_key AS "key", name AS "name"
      FROM song_migration_credits ORDER BY track_id, position`,
  )) {
    const list = artists.get(row.track) ?? [];
    if (!list.some((artist) => artist.key === row.key)) list.push({ key: row.key, name: row.name });
    artists.set(row.track, list);
  }
  const albums = new Map(
    db
      .all<{ id: number; key: string }>(
        sql`SELECT id AS "id", key AS "key" FROM song_migration_albums`,
      )
      .map((row) => [row.id, row.key] as const),
  );
  db.run(sql`DROP TABLE song_migration_credits`);
  db.run(sql`DROP TABLE song_migration_albums`);
  linkSongs(db, { artists, albums });
};
