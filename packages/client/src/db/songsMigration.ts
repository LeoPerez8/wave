/**
 * Migration `0086_songs` (#2468, #2470, #2471): plays point at songs (`songs.ts`). It makes the
 * song tables and `play_events.song_id`, and its step (`buildSongs`) links every Library file and
 * play once, in bounded time. It removes #2465's patches (`left_artist_credits`, `left_albums`,
 * their triggers, `deleted_track_artists`, `play_events.album_id`): a deleted file's plays keep
 * their credit through their song.
 *
 * Every reader counts songs: `song_totals` keeps each song's all-time plays (it replaces
 * `play_totals`, by file, and `streamed_totals`, by video), and the kept totals count by song
 * (`mKeptTotalsBySong`).
 */
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { mKeptTotalsBySong } from "./keptTotalsMigration.ts";
import { linkSongs } from "./songs.ts";

/** `song_totals`' columns, in the order `SONG_TOTALS` sums them. */
const SONG_TOTALS_COLUMNS = `song_id, plays, counted_plays, listened_ms, counted_listened_ms,
  last_played_at, last_counted_at`;

/** Each song's totals summed from the plays [plays] (a condition) picks. */
const songTotalsOf = (
  plays: string,
) => `SELECT song_id, count(*), sum(CASE WHEN counted THEN 1 ELSE 0 END),
    sum(listened_ms), sum(CASE WHEN counted THEN listened_ms ELSE 0 END), max(started_at),
    max(CASE WHEN counted THEN started_at END)
  FROM play_events WHERE ${plays} GROUP BY song_id`;

/** Each song's totals summed from its plays, as the triggers keep them: a removed play is in none. */
export const SONG_TOTALS = songTotalsOf("song_id IS NOT NULL AND NOT removed");

/** Which plays `song_totals` counts, as a condition on the play [row] (empty for its own row). */
type Totalled = (row: string) => string;

/** Every play of a song: the rule until plays could be removed. */
const everyPlay: Totalled = () => "";

/** Every play of a song the owner hasn't removed (`mSongTotalsWithRemovals`). */
const keptPlays: Totalled = (row) => ` AND NOT ${row === "" ? "" : `${row}.`}removed`;

/** Adds the play [row] to its song's totals. */
const addPlay = (row: string, totalled: Totalled = everyPlay) => `
  INSERT INTO song_totals (${SONG_TOTALS_COLUMNS})
    SELECT ${row}.song_id, 1, CASE WHEN ${row}.counted THEN 1 ELSE 0 END, ${row}.listened_ms,
      CASE WHEN ${row}.counted THEN ${row}.listened_ms ELSE 0 END, ${row}.started_at,
      CASE WHEN ${row}.counted THEN ${row}.started_at END
    WHERE ${row}.song_id IS NOT NULL${totalled(row)}
    ON CONFLICT (song_id) DO UPDATE SET plays = plays + 1,
      counted_plays = counted_plays + excluded.counted_plays,
      listened_ms = listened_ms + excluded.listened_ms,
      counted_listened_ms = counted_listened_ms + excluded.counted_listened_ms,
      last_played_at = max(last_played_at, excluded.last_played_at),
      last_counted_at = coalesce(max(last_counted_at, excluded.last_counted_at),
        last_counted_at, excluded.last_counted_at);`;

/**
 * Takes the play [row] out of its song's totals: its difference, not the song summed again, so
 * moving a song's plays (a merge) costs each play a few indexed steps, not the song's plays
 * squared (#2466). The latest play is looked up again only when [row] was it.
 */
const removePlay = (row: string, totalled: Totalled = everyPlay) => `
  DELETE FROM song_totals WHERE song_id = ${row}.song_id AND plays <= 1${totalled(row)};
  UPDATE song_totals SET plays = plays - 1,
    counted_plays = counted_plays - (CASE WHEN ${row}.counted THEN 1 ELSE 0 END),
    listened_ms = listened_ms - ${row}.listened_ms,
    counted_listened_ms = counted_listened_ms - (CASE WHEN ${row}.counted THEN ${row}.listened_ms ELSE 0 END),
    last_played_at = CASE WHEN ${row}.started_at < last_played_at THEN last_played_at
      ELSE coalesce((SELECT max(started_at) FROM play_events WHERE song_id = ${row}.song_id${totalled("")}), 0) END,
    last_counted_at = CASE WHEN NOT ${row}.counted OR ${row}.started_at < last_counted_at
      THEN last_counted_at
      ELSE (SELECT started_at FROM play_events WHERE song_id = ${row}.song_id AND counted${totalled("")}
        ORDER BY started_at DESC LIMIT 1) END
  WHERE song_id = ${row}.song_id${totalled(row)};`;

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
CREATE INDEX \`songs_stream_idx\` ON \`songs\` (\`id\`) WHERE \`credit_source\` = 'stream';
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
CREATE INDEX \`play_events_song_idx\` ON \`play_events\` (\`song_id\`, \`started_at\`);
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
DROP TRIGGER play_totals_insert;
--> statement-breakpoint
DROP TRIGGER play_totals_grow;
--> statement-breakpoint
DROP TRIGGER play_totals_change;
--> statement-breakpoint
DROP TRIGGER play_totals_delete;
--> statement-breakpoint
DROP TABLE play_totals;
--> statement-breakpoint
DROP TRIGGER streamed_totals_insert;
--> statement-breakpoint
DROP TRIGGER streamed_totals_change;
--> statement-breakpoint
DROP TRIGGER streamed_totals_delete;
--> statement-breakpoint
DROP TABLE streamed_totals;
--> statement-breakpoint
DROP INDEX play_events_album_idx;
--> statement-breakpoint
CREATE TABLE \`song_totals\` (
	\`song_id\` integer PRIMARY KEY NOT NULL,
	\`plays\` integer NOT NULL,
	\`counted_plays\` integer NOT NULL,
	\`listened_ms\` integer NOT NULL,
	\`counted_listened_ms\` integer NOT NULL,
	\`last_played_at\` integer NOT NULL,
	\`last_counted_at\` integer
);
--> statement-breakpoint
CREATE INDEX \`song_totals_counted_idx\` ON \`song_totals\` (\`counted_plays\`,\`last_counted_at\`);
--> statement-breakpoint
CREATE INDEX \`song_totals_last_played_idx\` ON \`song_totals\` (\`last_played_at\`);
--> statement-breakpoint
CREATE TRIGGER song_totals_insert AFTER INSERT ON play_events WHEN new.song_id IS NOT NULL BEGIN
${addPlay("new")}
END;
--> statement-breakpoint
CREATE TRIGGER song_totals_change AFTER UPDATE OF song_id, started_at, listened_ms, counted ON play_events
WHEN old.song_id IS NOT new.song_id OR old.started_at <> new.started_at
  OR old.listened_ms <> new.listened_ms OR old.counted <> new.counted BEGIN
${removePlay("old")}
${addPlay("new")}
END;
--> statement-breakpoint
CREATE TRIGGER song_totals_delete AFTER DELETE ON play_events WHEN old.song_id IS NOT NULL BEGIN
${removePlay("old")}
END;
--> statement-breakpoint
${mKeptTotalsBySong}
`;

/**
 * Part of migration `0098_play_removals` (#2671): `song_totals` leaves removed plays out. A
 * removal takes the play's own difference and its Undo adds it again, never the song summed anew.
 */
export const mSongTotalsWithRemovals = `DROP TRIGGER song_totals_insert;
--> statement-breakpoint
DROP TRIGGER song_totals_change;
--> statement-breakpoint
DROP TRIGGER song_totals_delete;
--> statement-breakpoint
CREATE TRIGGER song_totals_insert AFTER INSERT ON play_events
WHEN new.song_id IS NOT NULL AND NOT new.removed BEGIN
${addPlay("new", keptPlays)}
END;
--> statement-breakpoint
CREATE TRIGGER song_totals_change
AFTER UPDATE OF song_id, started_at, listened_ms, counted, removed ON play_events
WHEN NOT (old.removed AND new.removed) AND (old.song_id IS NOT new.song_id
  OR old.started_at <> new.started_at OR old.listened_ms <> new.listened_ms
  OR old.counted <> new.counted OR old.removed <> new.removed) BEGIN
${removePlay("old", keptPlays)}
${addPlay("new", keptPlays)}
END;
--> statement-breakpoint
CREATE TRIGGER song_totals_delete AFTER DELETE ON play_events
WHEN old.song_id IS NOT NULL AND NOT old.removed BEGIN
${removePlay("old", keptPlays)}
END;`;

/**
 * The step of `0086_songs`: links every file and play (`linkSongs`), deleted files' plays
 * keeping the artists and albums #2465 kept for them, staged by the migration's statements, then
 * sums each song's totals once and drops what only #2465's patches read (`play_events.album_id`).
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
  // The album a deleted file's plays kept, by play: the last reader of `album_id`.
  const playAlbums = new Map(
    db
      .all<{ id: number; albumId: number }>(
        sql`SELECT id AS "id", album_id AS "albumId" FROM play_events
          WHERE album_id IS NOT NULL AND song_id IS NULL`,
      )
      .map((row) => [row.id, row.albumId] as const),
  );
  db.run(sql`DROP TABLE song_migration_credits`);
  db.run(sql`DROP TABLE song_migration_albums`);
  linkSongs(db, { artists, albums, playAlbums });
  db.run(sql`ALTER TABLE play_events DROP COLUMN album_id`);
  // One pass sums every song's totals; the kept totals seed theirs in the app's steps, so what
  // linking owed them is moot.
  db.run(sql`DELETE FROM song_totals`);
  // The history as it stands here: plays can't be removed before `0098_play_removals`.
  db.run(
    sql.raw(
      `INSERT INTO song_totals (${SONG_TOTALS_COLUMNS}) ${songTotalsOf("song_id IS NOT NULL")}`,
    ),
  );
  db.run(sql`DELETE FROM owed_days`);
  db.run(sql`DELETE FROM played_songs`);
};
