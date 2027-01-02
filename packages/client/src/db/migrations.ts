/**
 * Hand-written migrations in the shape drizzle-kit generates for Expo
 * (`{ journal, migrations: { m0000 } }`), consumed by
 * `drizzle-orm/expo-sqlite/migrator`. Each migration must match `schema.ts`.
 * Never edit a migration that has shipped; add a new one. A migration whose
 * data SQL alone can't move runs a step from `steps`, in the same transaction,
 * just before or just after its statements (`migrateDatabase`).
 */

import { brazilianFunkSql, fileBrazilianFunk } from "./brazilianFunkMigration.ts";
import { legacySnapshotRows, timelineSnapshotRows } from "./playlistTimelineSnapshot.ts";
import type { LibraryDatabase } from "./database.ts";
import { mKeptPlayTotals, mQuietKeptTriggers } from "./keptTotalsMigration.ts";
import { mPlayRemovals } from "./playRemovalsMigration.ts";
import { recoverLeftCredits } from "./leftCredits.ts";
import { repairMergedDuplicates } from "./duplicateSongs.ts";
import { linkPlaylistItemSongs, mPlaylistItemSongs } from "./playlistItemSongs.ts";
import { mHomeFollowRevision } from "./homeFollowRevision.ts";
import { mLibraryCleanup } from "./libraryCleanup.ts";
import { mSongListRevision } from "./songListRevision.ts";
import { buildSongs, mSongs } from "./songsMigration.ts";
import { buildSongStars, mSongStars } from "./starsMigration.ts";
import { recoverStreams } from "./streamedCounter.ts";

const m0000 = `
CREATE TABLE \`artists\` (
	\`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	\`key\` text NOT NULL,
	\`name\` text NOT NULL,
	\`sort\` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX \`artists_key_unique\` ON \`artists\` (\`key\`);
--> statement-breakpoint
CREATE INDEX \`artists_sort_idx\` ON \`artists\` (\`sort\`);
--> statement-breakpoint
CREATE TABLE \`genres\` (
	\`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	\`key\` text NOT NULL,
	\`name\` text NOT NULL,
	\`sort\` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX \`genres_key_unique\` ON \`genres\` (\`key\`);
--> statement-breakpoint
CREATE INDEX \`genres_sort_idx\` ON \`genres\` (\`sort\`);
--> statement-breakpoint
CREATE TABLE \`folders\` (
	\`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	\`path\` text NOT NULL,
	\`name\` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX \`folders_path_unique\` ON \`folders\` (\`path\`);
--> statement-breakpoint
CREATE TABLE \`artwork\` (
	\`hash\` text PRIMARY KEY NOT NULL,
	\`path\` text NOT NULL,
	\`thumb_path\` text NOT NULL,
	\`palette\` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE \`albums\` (
	\`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	\`key\` text NOT NULL,
	\`title\` text NOT NULL,
	\`title_sort\` text NOT NULL,
	\`album_artist_id\` integer NOT NULL,
	\`year\` integer,
	\`artwork_hash\` text,
	\`compilation\` integer DEFAULT false NOT NULL,
	FOREIGN KEY (\`album_artist_id\`) REFERENCES \`artists\`(\`id\`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (\`artwork_hash\`) REFERENCES \`artwork\`(\`hash\`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX \`albums_key_unique\` ON \`albums\` (\`key\`);
--> statement-breakpoint
CREATE INDEX \`albums_title_sort_idx\` ON \`albums\` (\`title_sort\`);
--> statement-breakpoint
CREATE INDEX \`albums_album_artist_idx\` ON \`albums\` (\`album_artist_id\`);
--> statement-breakpoint
CREATE TABLE \`tracks\` (
	\`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	\`path\` text NOT NULL,
	\`folder_id\` integer NOT NULL,
	\`file_name\` text NOT NULL,
	\`size_bytes\` integer NOT NULL,
	\`modified_at\` integer NOT NULL,
	\`title\` text NOT NULL,
	\`title_sort\` text NOT NULL,
	\`artist_id\` integer NOT NULL,
	\`album_id\` integer NOT NULL,
	\`genre_id\` integer,
	\`year\` integer,
	\`track_number\` integer,
	\`track_total\` integer,
	\`disc_number\` integer,
	\`disc_total\` integer,
	\`duration_ms\` integer NOT NULL,
	\`sample_rate\` integer,
	\`bitrate_kbps\` integer,
	\`artwork_hash\` text,
	\`added_at\` integer NOT NULL,
	\`scanned_at\` integer NOT NULL,
	FOREIGN KEY (\`folder_id\`) REFERENCES \`folders\`(\`id\`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (\`artist_id\`) REFERENCES \`artists\`(\`id\`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (\`album_id\`) REFERENCES \`albums\`(\`id\`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (\`genre_id\`) REFERENCES \`genres\`(\`id\`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (\`artwork_hash\`) REFERENCES \`artwork\`(\`hash\`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX \`tracks_path_unique\` ON \`tracks\` (\`path\`);
--> statement-breakpoint
CREATE INDEX \`tracks_title_sort_idx\` ON \`tracks\` (\`title_sort\`);
--> statement-breakpoint
CREATE INDEX \`tracks_artist_idx\` ON \`tracks\` (\`artist_id\`);
--> statement-breakpoint
CREATE INDEX \`tracks_album_idx\` ON \`tracks\` (\`album_id\`);
--> statement-breakpoint
CREATE INDEX \`tracks_genre_idx\` ON \`tracks\` (\`genre_id\`);
--> statement-breakpoint
CREATE INDEX \`tracks_folder_idx\` ON \`tracks\` (\`folder_id\`);
--> statement-breakpoint
CREATE TABLE \`scan_roots\` (
	\`path\` text PRIMARY KEY NOT NULL,
	\`added_at\` integer NOT NULL,
	\`last_scanned_at\` integer
);
--> statement-breakpoint
CREATE TABLE \`excluded_folders\` (
	\`path\` text PRIMARY KEY NOT NULL,
	\`added_at\` integer NOT NULL
);
`;

// Installs from before this migration only ever had the default Music root.
const m0001 = `
ALTER TABLE \`scan_roots\` ADD \`is_default\` integer DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE \`scan_roots\` SET \`is_default\` = true;
`;

const m0002 = `
CREATE TABLE \`playback_state\` (
	\`id\` integer PRIMARY KEY NOT NULL,
	\`queue\` text NOT NULL,
	\`position_ms\` integer DEFAULT 0 NOT NULL,
	\`updated_at\` integer NOT NULL
);
`;

const m0003 = `
CREATE TABLE \`recent_searches\` (
	\`query\` text PRIMARY KEY NOT NULL,
	\`searched_at\` integer NOT NULL
);
`;

const m0004 = `
CREATE TABLE \`playlists\` (
	\`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	\`name\` text NOT NULL,
	\`created_at\` integer NOT NULL,
	\`updated_at\` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE \`playlist_items\` (
	\`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	\`playlist_id\` integer NOT NULL,
	\`track_id\` integer NOT NULL,
	\`position\` integer NOT NULL,
	\`added_at\` integer NOT NULL,
	FOREIGN KEY (\`playlist_id\`) REFERENCES \`playlists\`(\`id\`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (\`track_id\`) REFERENCES \`tracks\`(\`id\`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX \`playlist_items_playlist_position_idx\` ON \`playlist_items\` (\`playlist_id\`,\`position\`);
--> statement-breakpoint
CREATE INDEX \`playlist_items_track_idx\` ON \`playlist_items\` (\`track_id\`);
--> statement-breakpoint
CREATE TABLE \`favorites\` (
	\`track_id\` integer PRIMARY KEY NOT NULL,
	\`added_at\` integer NOT NULL,
	FOREIGN KEY (\`track_id\`) REFERENCES \`tracks\`(\`id\`) ON UPDATE no action ON DELETE cascade
);
`;

// No foreign key on track_id: history outlives deleted files (see schema.ts).
const m0005 = `
CREATE TABLE \`play_events\` (
	\`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	\`track_id\` integer NOT NULL,
	\`started_at\` integer NOT NULL,
	\`listened_ms\` integer NOT NULL,
	\`duration_ms\` integer,
	\`end_reason\` text NOT NULL,
	\`counted\` integer NOT NULL,
	\`context_type\` text,
	\`context_id\` text
);
--> statement-breakpoint
CREATE INDEX \`play_events_track_idx\` ON \`play_events\` (\`track_id\`);
--> statement-breakpoint
CREATE INDEX \`play_events_started_at_idx\` ON \`play_events\` (\`started_at\`);
`;

// Plays recorded before v2 came from the phone: Android Auto arrived with v2.
const m0006 = `
ALTER TABLE \`play_events\` ADD \`source\` text DEFAULT 'phone' NOT NULL;
`;

// Recounts every play on record under the 15-second rule, mirroring Core's
// \`isCountedPlay\` (COUNTED_PLAY_MS = 15000): more than 15 s listened, or a song
// of 15 s or less played to the end. The store test checks they agree.
const m0007 = `
UPDATE \`play_events\` SET \`counted\` = CASE
	WHEN \`listened_ms\` > 15000 THEN 1
	WHEN \`listened_ms\` > 0 AND \`end_reason\` = 'completed' AND \`duration_ms\` > 0 AND \`duration_ms\` <= 15000 THEN 1
	ELSE 0
END;
`;

// Artist images (Core's \`artistArtwork\`): filled in by the store after the
// next scan, so artists show their placeholder until then.
const m0008 = `
ALTER TABLE \`artists\` ADD \`artwork_hash\` text REFERENCES \`artwork\`(\`hash\`);
`;

// Artist photos (docs/spec.md): downloaded files and misses, by artist key.
const m0009 = `
CREATE TABLE \`artist_photos\` (
	\`artist_key\` text PRIMARY KEY NOT NULL,
	\`outcome\` text NOT NULL,
	\`checked_at\` integer NOT NULL,
	\`path\` text,
	\`thumb_path\` text
);
`;

// Plays keep their song's album and track artist once the song leaves the
// library (written then, by the store), so deleting songs doesn't change Stats.
const m0010 = `
ALTER TABLE \`play_events\` ADD \`album_id\` integer;
--> statement-breakpoint
ALTER TABLE \`play_events\` ADD \`artist_id\` integer;
`;

// Whether each song has lyrics (tags or sidecar), for the whole-Library lyrics
// and genre run. Only a scan can tell, so every indexed file is marked as
// changed (modified_at 0): the next scan reads them all again.
const m0011 = `
ALTER TABLE \`tracks\` ADD \`has_lyrics\` integer DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE \`tracks\` SET \`modified_at\` = 0;
`;

// A song credited to several artists belongs to each of them (docs/spec.md,
// glossary: Artist). Tracks and albums keep their credit as written, read from
// the whole-credit artist they had; the store then splits every credit into
// its artists and links them (`relinkCreditsIfUnlinked`), with no rescan.
const m0012 = `
ALTER TABLE \`tracks\` ADD \`artist_credit\` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE \`albums\` ADD \`album_artist_credit\` text DEFAULT '' NOT NULL;
--> statement-breakpoint
UPDATE \`tracks\` SET \`artist_credit\` = (SELECT \`name\` FROM \`artists\` WHERE \`artists\`.\`id\` = \`tracks\`.\`artist_id\`);
--> statement-breakpoint
UPDATE \`albums\` SET \`album_artist_credit\` = (SELECT \`name\` FROM \`artists\` WHERE \`artists\`.\`id\` = \`albums\`.\`album_artist_id\`);
--> statement-breakpoint
CREATE TABLE \`track_artists\` (
	\`track_id\` integer NOT NULL,
	\`artist_id\` integer NOT NULL,
	\`position\` integer NOT NULL,
	PRIMARY KEY(\`track_id\`, \`position\`),
	FOREIGN KEY (\`track_id\`) REFERENCES \`tracks\`(\`id\`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (\`artist_id\`) REFERENCES \`artists\`(\`id\`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX \`track_artists_artist_idx\` ON \`track_artists\` (\`artist_id\`);
--> statement-breakpoint
CREATE TABLE \`album_artists\` (
	\`album_id\` integer NOT NULL,
	\`artist_id\` integer NOT NULL,
	\`position\` integer NOT NULL,
	PRIMARY KEY(\`album_id\`, \`position\`),
	FOREIGN KEY (\`album_id\`) REFERENCES \`albums\`(\`id\`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (\`artist_id\`) REFERENCES \`artists\`(\`id\`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX \`album_artists_artist_idx\` ON \`album_artists\` (\`artist_id\`);
`;

// A deleted song's plays count for every artist its credit named (docs/spec.md,
// glossary: Artist), not only one: the store keeps them in
// \`deleted_track_artists\`. Songs deleted before keep the one artist their plays
// held (\`relinkCredits\` splits a whole credit among its artists once it's pruned).
const m0013 = `
CREATE TABLE \`deleted_track_artists\` (
	\`track_id\` integer NOT NULL,
	\`artist_id\` integer NOT NULL,
	\`position\` integer NOT NULL,
	PRIMARY KEY(\`track_id\`, \`position\`),
	FOREIGN KEY (\`artist_id\`) REFERENCES \`artists\`(\`id\`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX \`deleted_track_artists_artist_idx\` ON \`deleted_track_artists\` (\`artist_id\`);
--> statement-breakpoint
INSERT INTO \`deleted_track_artists\` (\`track_id\`, \`artist_id\`, \`position\`)
	SELECT \`track_id\`, min(\`artist_id\`), 0 FROM \`play_events\`
	WHERE \`artist_id\` IN (SELECT \`id\` FROM \`artists\`)
		AND \`track_id\` NOT IN (SELECT \`id\` FROM \`tracks\`)
	GROUP BY \`track_id\`;
--> statement-breakpoint
ALTER TABLE \`play_events\` DROP COLUMN \`artist_id\`;
`;

// The artist page's YT Music section (docs/spec.md, "YT Music"): the last
// answer for each artist, by artist key, shown for a week without asking again.
const m0014 = `
CREATE TABLE \`yt_artists\` (
	\`artist_key\` text PRIMARY KEY NOT NULL,
	\`outcome\` text NOT NULL,
	\`checked_at\` integer NOT NULL,
	\`browse_id\` text,
	\`page\` text
);
`;

// A tag's separate values are separate credits (docs/spec.md, glossary:
// Credit): tracks and albums keep each of them, so "Ariana Grande" and "Social
// House" never make one artist. Null is a single credit, the one written.
// The store still files the Library under its artists from the credits
// already stored (no rescan), but only a scan reads a tag's every value, so
// every indexed file is marked as changed (modified_at 0) as in 0011: the
// next scan reads them all again.
const m0015 = `
ALTER TABLE \`tracks\` ADD \`artist_credits\` text;
--> statement-breakpoint
ALTER TABLE \`albums\` ADD \`album_artist_credits\` text;
--> statement-breakpoint
UPDATE \`tracks\` SET \`modified_at\` = 0;
`;

// A playlist keeps songs the Library doesn't have (docs/spec.md, "Playlists"):
// an item is a Library track or a YT Music song (`yt_song`, Core's
// `writePlaylistYtSong`), never both. SQLite can't drop NOT NULL from a
// column, so the table is rebuilt; existing items keep their ids and places.
// Self-contained (no other migration's tables or columns), so it can take any
// number when merged.
const mPlaylistYtEntries = `
CREATE TABLE \`__new_playlist_items\` (
	\`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	\`playlist_id\` integer NOT NULL,
	\`track_id\` integer,
	\`yt_song\` text,
	\`position\` integer NOT NULL,
	\`added_at\` integer NOT NULL,
	FOREIGN KEY (\`playlist_id\`) REFERENCES \`playlists\`(\`id\`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (\`track_id\`) REFERENCES \`tracks\`(\`id\`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "playlist_items_one_song" CHECK((\`track_id\` IS NULL) <> (\`yt_song\` IS NULL))
);
--> statement-breakpoint
INSERT INTO \`__new_playlist_items\` (\`id\`, \`playlist_id\`, \`track_id\`, \`position\`, \`added_at\`)
	SELECT \`id\`, \`playlist_id\`, \`track_id\`, \`position\`, \`added_at\` FROM \`playlist_items\`;
--> statement-breakpoint
DROP TABLE \`playlist_items\`;
--> statement-breakpoint
ALTER TABLE \`__new_playlist_items\` RENAME TO \`playlist_items\`;
--> statement-breakpoint
CREATE INDEX \`playlist_items_playlist_position_idx\` ON \`playlist_items\` (\`playlist_id\`,\`position\`);
--> statement-breakpoint
CREATE INDEX \`playlist_items_track_idx\` ON \`playlist_items\` (\`track_id\`);
`;

// Plays imported from BlackPlayer's track stats (docs/spec.md, "Importing
// BlackPlayer stats"): marked, so an import never adds the same plays twice.
// Wave's own plays are null.
const mImportedPlays = `
ALTER TABLE \`play_events\` ADD \`imported_from\` text;
`;

// What the Wave account needs to know songs across phones and merge rows
// (docs/spec.md, "Wave account and sync"):
// - this install's phone id (\`phone\`), random;
// - tracks: a recording key and a YouTube video id, and a path that can be
//   null (a missing song). SQLite can't drop NOT NULL, so \`tracks\` is rebuilt
//   with its ids and the AUTOINCREMENT counter (a deleted song's plays keep
//   an id no new song takes). Dropping it with foreign keys on (the migrator
//   runs in one transaction, where the pragma can't change) deletes the rows
//   that reference it, so its credit links, stars and playlist entries are
//   copied aside first and put back;
// - playlists and entries: an id made on the phone (\`sync_id\`); entries an
//   order key instead of a position, given in their current order: the
//   keys adding them one by one at the end makes (Core's \`orderKeyBetween\`:
//   \`a0\`…\`az\`, \`b00\`…\`bzz\`, \`c000\`…);
// - playlists, entries and stars: when they last changed and on which phone
//   (\`changed_at\`, \`phone_id\`), and \`deleted\` for tombstones. Existing rows
//   are stamped by this phone, when they were last changed or made;
// - plays: the recording key, filled in by the store once it has keyed the
//   tracks (\`keyRecordings\`); plays of songs deleted before keep none;
// - when each synced preference last changed (\`preference_changes\`).
const mSyncIdentity = `
CREATE TABLE \`phone\` (
	\`id\` integer PRIMARY KEY NOT NULL,
	\`phone_id\` text NOT NULL
);
--> statement-breakpoint
INSERT INTO \`phone\` (\`id\`, \`phone_id\`) VALUES (1, lower(hex(randomblob(16))));
--> statement-breakpoint
CREATE TABLE \`__keep_sequence\` AS SELECT \`name\`, \`seq\` FROM \`sqlite_sequence\`
	WHERE \`name\` IN ('tracks', 'playlists', 'playlist_items');
--> statement-breakpoint
CREATE TABLE \`__keep_track_artists\` AS SELECT * FROM \`track_artists\`;
--> statement-breakpoint
CREATE TABLE \`__keep_favorites\` AS SELECT * FROM \`favorites\`;
--> statement-breakpoint
CREATE TABLE \`__keep_playlists\` AS SELECT * FROM \`playlists\`;
--> statement-breakpoint
CREATE TABLE \`__keep_playlist_items\` AS SELECT * FROM \`playlist_items\`;
--> statement-breakpoint
DROP TABLE \`favorites\`;
--> statement-breakpoint
DROP TABLE \`playlist_items\`;
--> statement-breakpoint
DROP TABLE \`playlists\`;
--> statement-breakpoint
CREATE TABLE \`__new_tracks\` (
	\`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	\`path\` text,
	\`recording_key\` text,
	\`video_id\` text,
	\`folder_id\` integer NOT NULL,
	\`file_name\` text NOT NULL,
	\`size_bytes\` integer NOT NULL,
	\`modified_at\` integer NOT NULL,
	\`title\` text NOT NULL,
	\`title_sort\` text NOT NULL,
	\`artist_id\` integer NOT NULL,
	\`artist_credit\` text DEFAULT '' NOT NULL,
	\`artist_credits\` text,
	\`album_id\` integer NOT NULL,
	\`genre_id\` integer,
	\`year\` integer,
	\`track_number\` integer,
	\`track_total\` integer,
	\`disc_number\` integer,
	\`disc_total\` integer,
	\`duration_ms\` integer NOT NULL,
	\`sample_rate\` integer,
	\`bitrate_kbps\` integer,
	\`artwork_hash\` text,
	\`has_lyrics\` integer DEFAULT false NOT NULL,
	\`added_at\` integer NOT NULL,
	\`scanned_at\` integer NOT NULL,
	FOREIGN KEY (\`folder_id\`) REFERENCES \`folders\`(\`id\`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (\`artist_id\`) REFERENCES \`artists\`(\`id\`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (\`album_id\`) REFERENCES \`albums\`(\`id\`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (\`genre_id\`) REFERENCES \`genres\`(\`id\`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (\`artwork_hash\`) REFERENCES \`artwork\`(\`hash\`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO \`__new_tracks\` (\`id\`, \`path\`, \`folder_id\`, \`file_name\`, \`size_bytes\`, \`modified_at\`, \`title\`, \`title_sort\`, \`artist_id\`, \`artist_credit\`, \`artist_credits\`, \`album_id\`, \`genre_id\`, \`year\`, \`track_number\`, \`track_total\`, \`disc_number\`, \`disc_total\`, \`duration_ms\`, \`sample_rate\`, \`bitrate_kbps\`, \`artwork_hash\`, \`has_lyrics\`, \`added_at\`, \`scanned_at\`)
	SELECT \`id\`, \`path\`, \`folder_id\`, \`file_name\`, \`size_bytes\`, \`modified_at\`, \`title\`, \`title_sort\`, \`artist_id\`, \`artist_credit\`, \`artist_credits\`, \`album_id\`, \`genre_id\`, \`year\`, \`track_number\`, \`track_total\`, \`disc_number\`, \`disc_total\`, \`duration_ms\`, \`sample_rate\`, \`bitrate_kbps\`, \`artwork_hash\`, \`has_lyrics\`, \`added_at\`, \`scanned_at\` FROM \`tracks\`;
--> statement-breakpoint
DROP TABLE \`tracks\`;
--> statement-breakpoint
ALTER TABLE \`__new_tracks\` RENAME TO \`tracks\`;
--> statement-breakpoint
CREATE UNIQUE INDEX \`tracks_path_unique\` ON \`tracks\` (\`path\`);
--> statement-breakpoint
CREATE INDEX \`tracks_title_sort_idx\` ON \`tracks\` (\`title_sort\`);
--> statement-breakpoint
CREATE INDEX \`tracks_artist_idx\` ON \`tracks\` (\`artist_id\`);
--> statement-breakpoint
CREATE INDEX \`tracks_album_idx\` ON \`tracks\` (\`album_id\`);
--> statement-breakpoint
CREATE INDEX \`tracks_genre_idx\` ON \`tracks\` (\`genre_id\`);
--> statement-breakpoint
CREATE INDEX \`tracks_folder_idx\` ON \`tracks\` (\`folder_id\`);
--> statement-breakpoint
CREATE INDEX \`tracks_recording_key_idx\` ON \`tracks\` (\`recording_key\`);
--> statement-breakpoint
INSERT INTO \`track_artists\` (\`track_id\`, \`artist_id\`, \`position\`)
	SELECT \`track_id\`, \`artist_id\`, \`position\` FROM \`__keep_track_artists\`;
--> statement-breakpoint
CREATE TABLE \`playlists\` (
	\`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	\`sync_id\` text NOT NULL,
	\`name\` text NOT NULL,
	\`created_at\` integer NOT NULL,
	\`updated_at\` integer NOT NULL,
	\`changed_at\` integer NOT NULL,
	\`phone_id\` text NOT NULL,
	\`deleted\` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX \`playlists_sync_id_unique\` ON \`playlists\` (\`sync_id\`);
--> statement-breakpoint
CREATE INDEX \`playlists_changed_at_idx\` ON \`playlists\` (\`changed_at\`);
--> statement-breakpoint
INSERT INTO \`playlists\` (\`id\`, \`sync_id\`, \`name\`, \`created_at\`, \`updated_at\`, \`changed_at\`, \`phone_id\`)
	SELECT \`id\`, lower(hex(randomblob(16))), \`name\`, \`created_at\`, \`updated_at\`, \`updated_at\`,
		(SELECT \`phone_id\` FROM \`phone\`)
	FROM \`__keep_playlists\`;
--> statement-breakpoint
CREATE TABLE \`playlist_items\` (
	\`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	\`sync_id\` text NOT NULL,
	\`playlist_id\` integer NOT NULL,
	\`track_id\` integer,
	\`yt_song\` text,
	\`order_key\` text NOT NULL,
	\`added_at\` integer NOT NULL,
	\`changed_at\` integer NOT NULL,
	\`phone_id\` text NOT NULL,
	\`deleted\` integer DEFAULT false NOT NULL,
	FOREIGN KEY (\`playlist_id\`) REFERENCES \`playlists\`(\`id\`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (\`track_id\`) REFERENCES \`tracks\`(\`id\`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "playlist_items_one_song" CHECK((\`track_id\` IS NULL) <> (\`yt_song\` IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX \`playlist_items_sync_id_unique\` ON \`playlist_items\` (\`sync_id\`);
--> statement-breakpoint
CREATE INDEX \`playlist_items_playlist_order_idx\` ON \`playlist_items\` (\`playlist_id\`,\`order_key\`,\`sync_id\`);
--> statement-breakpoint
CREATE INDEX \`playlist_items_track_idx\` ON \`playlist_items\` (\`track_id\`);
--> statement-breakpoint
CREATE INDEX \`playlist_items_changed_at_idx\` ON \`playlist_items\` (\`changed_at\`);
--> statement-breakpoint
INSERT INTO \`playlist_items\` (\`id\`, \`sync_id\`, \`playlist_id\`, \`track_id\`, \`yt_song\`, \`order_key\`, \`added_at\`, \`changed_at\`, \`phone_id\`)
	SELECT \`id\`, lower(hex(randomblob(16))), \`playlist_id\`, \`track_id\`, \`yt_song\`,
		CASE
			WHEN \`rank\` < 62 THEN 'a' || substr(\`digits\`, \`rank\` + 1, 1)
			WHEN \`rank\` < 3906 THEN 'b'
				|| substr(\`digits\`, (\`rank\` - 62) / 62 + 1, 1)
				|| substr(\`digits\`, (\`rank\` - 62) % 62 + 1, 1)
			ELSE 'c'
				|| substr(\`digits\`, (\`rank\` - 3906) / 3844 + 1, 1)
				|| substr(\`digits\`, (\`rank\` - 3906) / 62 % 62 + 1, 1)
				|| substr(\`digits\`, (\`rank\` - 3906) % 62 + 1, 1)
		END,
		\`added_at\`, \`added_at\`, (SELECT \`phone_id\` FROM \`phone\`)
	FROM (
		SELECT *,
			row_number() OVER (PARTITION BY \`playlist_id\` ORDER BY \`position\`, \`id\`) - 1 AS \`rank\`,
			'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz' AS \`digits\`
		FROM \`__keep_playlist_items\`
	);
--> statement-breakpoint
CREATE TABLE \`favorites\` (
	\`track_id\` integer PRIMARY KEY NOT NULL,
	\`added_at\` integer NOT NULL,
	\`changed_at\` integer NOT NULL,
	\`phone_id\` text NOT NULL,
	\`deleted\` integer DEFAULT false NOT NULL,
	FOREIGN KEY (\`track_id\`) REFERENCES \`tracks\`(\`id\`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX \`favorites_changed_at_idx\` ON \`favorites\` (\`changed_at\`);
--> statement-breakpoint
INSERT INTO \`favorites\` (\`track_id\`, \`added_at\`, \`changed_at\`, \`phone_id\`)
	SELECT \`track_id\`, \`added_at\`, \`added_at\`, (SELECT \`phone_id\` FROM \`phone\`) FROM \`__keep_favorites\`;
--> statement-breakpoint
UPDATE \`sqlite_sequence\` SET \`seq\` = max(\`seq\`, (SELECT \`k\`.\`seq\` FROM \`__keep_sequence\` \`k\` WHERE \`k\`.\`name\` = \`sqlite_sequence\`.\`name\`))
	WHERE \`name\` IN (SELECT \`name\` FROM \`__keep_sequence\`);
--> statement-breakpoint
INSERT INTO \`sqlite_sequence\` (\`name\`, \`seq\`)
	SELECT \`name\`, \`seq\` FROM \`__keep_sequence\`
	WHERE \`name\` NOT IN (SELECT \`name\` FROM \`sqlite_sequence\`);
--> statement-breakpoint
DROP TABLE \`__keep_sequence\`;
--> statement-breakpoint
DROP TABLE \`__keep_track_artists\`;
--> statement-breakpoint
DROP TABLE \`__keep_favorites\`;
--> statement-breakpoint
DROP TABLE \`__keep_playlists\`;
--> statement-breakpoint
DROP TABLE \`__keep_playlist_items\`;
--> statement-breakpoint
ALTER TABLE \`play_events\` ADD \`recording_key\` text;
--> statement-breakpoint
CREATE TABLE \`preference_changes\` (
	\`key\` text PRIMARY KEY NOT NULL,
	\`changed_at\` integer NOT NULL,
	\`phone_id\` text NOT NULL
);
`;

// What syncing with the Wave account keeps (docs/spec.md, "Wave account and sync"):
// - plays: an id that is the same on every phone (\`sync_id\`; Wave's own plays get
//   a random one here, imported ones get theirs from the store once their songs
//   are keyed), and which play is going on now (\`ongoing\`: the latest of Wave's
//   own, which the player may still be on);
// - whether each synced row's last change is on the account (\`pushed\`): none yet;
// - the account's songs as this phone knows them (\`account_songs\`), the rows it
//   sent that wait for a song or a playlist (\`sync_pending\`), and where syncing
//   stands (\`sync_state\`: no account joined yet).
const mSyncState = `
ALTER TABLE \`play_events\` ADD \`sync_id\` text;
--> statement-breakpoint
ALTER TABLE \`play_events\` ADD \`ongoing\` integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE \`play_events\` ADD \`pushed\` integer DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE \`play_events\` SET \`sync_id\` = lower(hex(randomblob(16))) WHERE \`imported_from\` IS NULL;
--> statement-breakpoint
UPDATE \`play_events\` SET \`ongoing\` = true
	WHERE \`id\` = (SELECT max(\`id\`) FROM \`play_events\` WHERE \`imported_from\` IS NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX \`play_events_sync_id_unique\` ON \`play_events\` (\`sync_id\`);
--> statement-breakpoint
CREATE INDEX \`play_events_pushed_idx\` ON \`play_events\` (\`pushed\`);
--> statement-breakpoint
ALTER TABLE \`playlists\` ADD \`pushed\` integer DEFAULT false NOT NULL;
--> statement-breakpoint
CREATE INDEX \`playlists_pushed_idx\` ON \`playlists\` (\`pushed\`);
--> statement-breakpoint
ALTER TABLE \`playlist_items\` ADD \`pushed\` integer DEFAULT false NOT NULL;
--> statement-breakpoint
CREATE INDEX \`playlist_items_pushed_idx\` ON \`playlist_items\` (\`pushed\`);
--> statement-breakpoint
ALTER TABLE \`favorites\` ADD \`pushed\` integer DEFAULT false NOT NULL;
--> statement-breakpoint
CREATE INDEX \`favorites_pushed_idx\` ON \`favorites\` (\`pushed\`);
--> statement-breakpoint
ALTER TABLE \`preference_changes\` ADD \`pushed\` integer DEFAULT false NOT NULL;
--> statement-breakpoint
CREATE TABLE \`account_songs\` (
	\`recording_key\` text PRIMARY KEY NOT NULL,
	\`song\` text,
	\`changed_at\` integer NOT NULL,
	\`phone_id\` text NOT NULL,
	\`deleted\` integer DEFAULT false NOT NULL,
	\`pushed\` integer DEFAULT false NOT NULL,
	\`local\` text
);
--> statement-breakpoint
CREATE INDEX \`account_songs_pushed_idx\` ON \`account_songs\` (\`pushed\`);
--> statement-breakpoint
CREATE TABLE \`sync_pending\` (
	\`kind\` text NOT NULL,
	\`id\` text NOT NULL,
	\`song_key\` text,
	\`playlist_key\` text,
	\`row\` text NOT NULL,
	PRIMARY KEY(\`kind\`, \`id\`)
);
--> statement-breakpoint
CREATE INDEX \`sync_pending_song_idx\` ON \`sync_pending\` (\`song_key\`);
--> statement-breakpoint
CREATE INDEX \`sync_pending_playlist_idx\` ON \`sync_pending\` (\`playlist_key\`);
--> statement-breakpoint
CREATE TABLE \`sync_state\` (
	\`id\` integer PRIMARY KEY NOT NULL,
	\`account\` text,
	\`cursor\` text
);
--> statement-breakpoint
INSERT INTO \`sync_state\` (\`id\`) VALUES (1);
`;

// Removals whose rows went with their song, waiting to go up as tombstones
// (\`sync_removals\`): a removed song's star and entries, a retagged song's old star.
const mSyncRemovals = `
CREATE TABLE \`sync_removals\` (
	\`kind\` text NOT NULL,
	\`id\` text NOT NULL,
	\`changed_at\` integer NOT NULL,
	\`phone_id\` text NOT NULL,
	PRIMARY KEY(\`kind\`, \`id\`)
);
`;

// A playlist's own image, shown in place of its mosaic. It stays on this phone.
const mPlaylistImages = `
ALTER TABLE \`playlists\` ADD \`image_path\` text;
--> statement-breakpoint
ALTER TABLE \`playlists\` ADD \`image_thumb_path\` text;
`;

// A revision counter per playlist (\`playlist_revisions\`), raised by triggers on
// every write that can change a playlist's mosaic or totals, from this phone
// or pulled from the Wave account; row 0 is the Library's tracks, albums and
// covers. Updates that can't change them (\`pushed\`, stamps) don't raise it.
const mPlaylistRevisions = `
CREATE TABLE \`playlist_revisions\` (
	\`playlist_id\` integer PRIMARY KEY NOT NULL,
	\`revision\` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TRIGGER \`playlist_items_revise_insert\` AFTER INSERT ON \`playlist_items\`
BEGIN
	INSERT INTO \`playlist_revisions\` (\`playlist_id\`, \`revision\`) VALUES (NEW.\`playlist_id\`, 1)
		ON CONFLICT (\`playlist_id\`) DO UPDATE SET \`revision\` = \`revision\` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER \`playlist_items_revise_update\`
AFTER UPDATE OF \`playlist_id\`, \`track_id\`, \`yt_song\`, \`order_key\`, \`sync_id\`, \`deleted\`
ON \`playlist_items\`
BEGIN
	INSERT INTO \`playlist_revisions\` (\`playlist_id\`, \`revision\`) VALUES (NEW.\`playlist_id\`, 1)
		ON CONFLICT (\`playlist_id\`) DO UPDATE SET \`revision\` = \`revision\` + 1;
	INSERT INTO \`playlist_revisions\` (\`playlist_id\`, \`revision\`)
		SELECT OLD.\`playlist_id\`, 1 WHERE OLD.\`playlist_id\` <> NEW.\`playlist_id\`
		ON CONFLICT (\`playlist_id\`) DO UPDATE SET \`revision\` = \`revision\` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER \`playlist_items_revise_delete\` AFTER DELETE ON \`playlist_items\`
BEGIN
	INSERT INTO \`playlist_revisions\` (\`playlist_id\`, \`revision\`) VALUES (OLD.\`playlist_id\`, 1)
		ON CONFLICT (\`playlist_id\`) DO UPDATE SET \`revision\` = \`revision\` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER \`tracks_revise_playlists\` AFTER UPDATE OF \`duration_ms\`, \`album_id\` ON \`tracks\`
WHEN OLD.\`duration_ms\` IS NOT NEW.\`duration_ms\` OR OLD.\`album_id\` IS NOT NEW.\`album_id\`
BEGIN
	INSERT INTO \`playlist_revisions\` (\`playlist_id\`, \`revision\`) VALUES (0, 1)
		ON CONFLICT (\`playlist_id\`) DO UPDATE SET \`revision\` = \`revision\` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER \`albums_revise_playlists\` AFTER UPDATE OF \`artwork_hash\` ON \`albums\`
WHEN OLD.\`artwork_hash\` IS NOT NEW.\`artwork_hash\`
BEGIN
	INSERT INTO \`playlist_revisions\` (\`playlist_id\`, \`revision\`) VALUES (0, 1)
		ON CONFLICT (\`playlist_id\`) DO UPDATE SET \`revision\` = \`revision\` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER \`artwork_revise_playlists_insert\` AFTER INSERT ON \`artwork\`
BEGIN
	INSERT INTO \`playlist_revisions\` (\`playlist_id\`, \`revision\`) VALUES (0, 1)
		ON CONFLICT (\`playlist_id\`) DO UPDATE SET \`revision\` = \`revision\` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER \`artwork_revise_playlists_update\` AFTER UPDATE OF \`path\`, \`thumb_path\` ON \`artwork\`
WHEN OLD.\`path\` IS NOT NEW.\`path\` OR OLD.\`thumb_path\` IS NOT NEW.\`thumb_path\`
BEGIN
	INSERT INTO \`playlist_revisions\` (\`playlist_id\`, \`revision\`) VALUES (0, 1)
		ON CONFLICT (\`playlist_id\`) DO UPDATE SET \`revision\` = \`revision\` + 1;
END;
--> statement-breakpoint
CREATE TRIGGER \`artwork_revise_playlists_delete\` AFTER DELETE ON \`artwork\`
BEGIN
	INSERT INTO \`playlist_revisions\` (\`playlist_id\`, \`revision\`) VALUES (0, 1)
		ON CONFLICT (\`playlist_id\`) DO UPDATE SET \`revision\` = \`revision\` + 1;
END;
`;

// Each played track's all-time listening (\`play_totals\`), summed from the
// history once, then kept by triggers as plays are written: an insert or a
// play that only grows (listened longer, counted now, an album kept) adds its
// difference; any other edit, or a deletion, sums the tracks it touched again.
// Edits that don't change what is summed (pushed, sync ids, ongoing) fire nothing.
const mPlayTotals = `
CREATE TABLE \`play_totals\` (
	\`track_id\` integer PRIMARY KEY NOT NULL,
	\`plays\` integer NOT NULL,
	\`counted_plays\` integer NOT NULL,
	\`listened_ms\` integer NOT NULL,
	\`counted_listened_ms\` integer NOT NULL,
	\`last_played_at\` integer NOT NULL,
	\`last_counted_at\` integer,
	\`album_id\` integer
);
--> statement-breakpoint
CREATE INDEX \`play_totals_counted_idx\` ON \`play_totals\` (\`counted_plays\`,\`last_counted_at\`);
--> statement-breakpoint
CREATE INDEX \`play_totals_last_played_idx\` ON \`play_totals\` (\`last_played_at\`);
--> statement-breakpoint
INSERT INTO \`play_totals\` (\`track_id\`, \`plays\`, \`counted_plays\`, \`listened_ms\`, \`counted_listened_ms\`, \`last_played_at\`, \`last_counted_at\`, \`album_id\`)
	SELECT \`track_id\`, count(*), sum(CASE WHEN \`counted\` THEN 1 ELSE 0 END), sum(\`listened_ms\`),
		sum(CASE WHEN \`counted\` THEN \`listened_ms\` ELSE 0 END), max(\`started_at\`),
		max(CASE WHEN \`counted\` THEN \`started_at\` END), max(CASE WHEN \`counted\` THEN \`album_id\` END)
	FROM \`play_events\` GROUP BY \`track_id\`;
--> statement-breakpoint
CREATE TRIGGER \`play_totals_insert\` AFTER INSERT ON \`play_events\` BEGIN
	INSERT INTO \`play_totals\` (\`track_id\`, \`plays\`, \`counted_plays\`, \`listened_ms\`, \`counted_listened_ms\`, \`last_played_at\`)
		SELECT new.\`track_id\`, 0, 0, 0, 0, new.\`started_at\`
		WHERE NOT EXISTS (SELECT 1 FROM \`play_totals\` WHERE \`track_id\` = new.\`track_id\`);
	UPDATE \`play_totals\` SET
		\`plays\` = \`plays\` + 1,
		\`counted_plays\` = \`counted_plays\` + (CASE WHEN new.\`counted\` THEN 1 ELSE 0 END),
		\`listened_ms\` = \`listened_ms\` + new.\`listened_ms\`,
		\`counted_listened_ms\` = \`counted_listened_ms\` + (CASE WHEN new.\`counted\` THEN new.\`listened_ms\` ELSE 0 END),
		\`last_played_at\` = max(\`last_played_at\`, new.\`started_at\`),
		\`last_counted_at\` = CASE WHEN new.\`counted\`
			THEN max(coalesce(\`last_counted_at\`, new.\`started_at\`), new.\`started_at\`) ELSE \`last_counted_at\` END,
		\`album_id\` = CASE WHEN new.\`counted\` AND new.\`album_id\` IS NOT NULL
			THEN max(coalesce(\`album_id\`, new.\`album_id\`), new.\`album_id\`) ELSE \`album_id\` END
	WHERE \`track_id\` = new.\`track_id\`;
END;
--> statement-breakpoint
CREATE TRIGGER \`play_totals_grow\` AFTER UPDATE OF \`track_id\`, \`started_at\`, \`listened_ms\`, \`counted\`, \`album_id\` ON \`play_events\`
WHEN new.\`track_id\` = old.\`track_id\` AND new.\`started_at\` >= old.\`started_at\`
	AND (new.\`counted\` OR NOT old.\`counted\`)
	AND (NOT old.\`counted\` OR old.\`album_id\` IS NULL OR coalesce(new.\`album_id\` >= old.\`album_id\`, 0))
BEGIN
	UPDATE \`play_totals\` SET
		\`counted_plays\` = \`counted_plays\` - (CASE WHEN old.\`counted\` THEN 1 ELSE 0 END) + (CASE WHEN new.\`counted\` THEN 1 ELSE 0 END),
		\`listened_ms\` = \`listened_ms\` - old.\`listened_ms\` + new.\`listened_ms\`,
		\`counted_listened_ms\` = \`counted_listened_ms\` - (CASE WHEN old.\`counted\` THEN old.\`listened_ms\` ELSE 0 END)
			+ (CASE WHEN new.\`counted\` THEN new.\`listened_ms\` ELSE 0 END),
		\`last_played_at\` = max(\`last_played_at\`, new.\`started_at\`),
		\`last_counted_at\` = CASE WHEN new.\`counted\`
			THEN max(coalesce(\`last_counted_at\`, new.\`started_at\`), new.\`started_at\`) ELSE \`last_counted_at\` END,
		\`album_id\` = CASE WHEN new.\`counted\` AND new.\`album_id\` IS NOT NULL
			THEN max(coalesce(\`album_id\`, new.\`album_id\`), new.\`album_id\`) ELSE \`album_id\` END
	WHERE \`track_id\` = new.\`track_id\`;
END;
--> statement-breakpoint
CREATE TRIGGER \`play_totals_change\` AFTER UPDATE OF \`track_id\`, \`started_at\`, \`listened_ms\`, \`counted\`, \`album_id\` ON \`play_events\`
WHEN NOT (new.\`track_id\` = old.\`track_id\` AND new.\`started_at\` >= old.\`started_at\`
	AND (new.\`counted\` OR NOT old.\`counted\`)
	AND (NOT old.\`counted\` OR old.\`album_id\` IS NULL OR coalesce(new.\`album_id\` >= old.\`album_id\`, 0)))
BEGIN
	DELETE FROM \`play_totals\` WHERE \`track_id\` IN (old.\`track_id\`, new.\`track_id\`);
	INSERT INTO \`play_totals\` (\`track_id\`, \`plays\`, \`counted_plays\`, \`listened_ms\`, \`counted_listened_ms\`, \`last_played_at\`, \`last_counted_at\`, \`album_id\`)
	SELECT \`track_id\`, count(*), sum(CASE WHEN \`counted\` THEN 1 ELSE 0 END), sum(\`listened_ms\`),
		sum(CASE WHEN \`counted\` THEN \`listened_ms\` ELSE 0 END), max(\`started_at\`),
		max(CASE WHEN \`counted\` THEN \`started_at\` END), max(CASE WHEN \`counted\` THEN \`album_id\` END)
	FROM \`play_events\` WHERE \`track_id\` IN (old.\`track_id\`, new.\`track_id\`) GROUP BY \`track_id\`;
END;
--> statement-breakpoint
CREATE TRIGGER \`play_totals_delete\` AFTER DELETE ON \`play_events\` BEGIN
	DELETE FROM \`play_totals\` WHERE \`track_id\` = old.\`track_id\`;
	INSERT INTO \`play_totals\` (\`track_id\`, \`plays\`, \`counted_plays\`, \`listened_ms\`, \`counted_listened_ms\`, \`last_played_at\`, \`last_counted_at\`, \`album_id\`)
	SELECT \`track_id\`, count(*), sum(CASE WHEN \`counted\` THEN 1 ELSE 0 END), sum(\`listened_ms\`),
		sum(CASE WHEN \`counted\` THEN \`listened_ms\` ELSE 0 END), max(\`started_at\`),
		max(CASE WHEN \`counted\` THEN \`started_at\` END), max(CASE WHEN \`counted\` THEN \`album_id\` END)
	FROM \`play_events\` WHERE \`track_id\` = old.\`track_id\` GROUP BY \`track_id\`;
END;
`;

// The plays by where they were played from, so when each playlist was last
// played is read without going through the whole history.
const mPlayContexts = `
CREATE INDEX \`play_events_context_idx\` ON \`play_events\` (\`context_type\`,\`context_id\`,\`started_at\`);
`;

// The unsearched songs' titles (\`schema.ts\`'s \`unsearchedTitleIn\`, which
// queries must write exactly so), so settling one finds the entries holding it
// without reading every playlist's.
const mUnsearchedTitles = `
CREATE INDEX \`playlist_items_unsearched_title_idx\` ON \`playlist_items\` (CASE WHEN (CASE WHEN json_valid(\`yt_song\`)
  THEN json_type(\`yt_song\`, '$.unsearched') = 'true' END IS 1)
  THEN json_extract(\`yt_song\`, '$.title') END);
`;

// Whether each song is explicit, as its file's advisory tag says (Core's
// \`explicitFromAdvisory\`). Only a scan can tell, so every indexed file is
// marked as changed (modified_at 0): the next scan reads them all again.
const mExplicit = `
ALTER TABLE \`tracks\` ADD \`explicit\` text DEFAULT 'unknown' NOT NULL;
--> statement-breakpoint
UPDATE \`tracks\` SET \`modified_at\` = 0;
`;

// The liked songs Also add to Favorites stars once they enter the Library
// (pending favorites; 0074 makes them favorites without a file).
const mPendingFavorites = `
CREATE TABLE \`pending_favorites\` (
	\`video_id\` text PRIMARY KEY NOT NULL,
	\`title\` text NOT NULL,
	\`artists\` text NOT NULL,
	\`duration_ms\` integer,
	\`added_at\` integer NOT NULL
);
`;

// Lyrics the Lyrics view found online for non-D songs, and its misses, by
// video (\`schema.ts\`'s \`savedLyrics\`).
const mSavedLyrics = `
CREATE TABLE \`saved_lyrics\` (
	\`video_id\` text PRIMARY KEY NOT NULL,
	\`lyrics\` text,
	\`synced\` integer DEFAULT false NOT NULL,
	\`checked_at\` integer NOT NULL
);
`;

// The songs a quality replacement found no better copy of (\`schema.ts\`'s \`noBetterCopies\`).
const mNoBetterCopies = `
CREATE TABLE \`no_better_copies\` (
	\`track_id\` integer NOT NULL,
	\`direction\` text NOT NULL,
	PRIMARY KEY(\`track_id\`, \`direction\`),
	FOREIGN KEY (\`track_id\`) REFERENCES \`tracks\`(\`id\`) ON UPDATE no action ON DELETE cascade
);
`;

// Library songs the Lyrics view's online search found no lyrics for
// (\`schema.ts\`'s \`lyricsMisses\`).
const mLyricsMisses = `
CREATE TABLE \`lyrics_misses\` (
	\`track_id\` integer PRIMARY KEY NOT NULL,
	\`checked_at\` integer NOT NULL,
	FOREIGN KEY (\`track_id\`) REFERENCES \`tracks\`(\`id\`) ON UPDATE no action ON DELETE cascade
);
`;

// YT Music songs the owner streamed (\`schema.ts\`'s \`streamedSongs\`), for Home's mixes.
const mStreamedSongs = `
CREATE TABLE \`streamed_songs\` (
	\`video_id\` text PRIMARY KEY NOT NULL,
	\`song\` text NOT NULL,
	\`plays\` integer NOT NULL,
	\`first_played_at\` integer NOT NULL,
	\`last_played_at\` integer NOT NULL
);
`;

// A song tagged with several genres counts in each of their families for
// Genre mixes (docs/spec.md, "Genre mixes"): tracks keep every value of a
// multi-value genre tag (\`schema.ts\`'s \`genres\`), while the Library still
// files them under the first. Only a scan reads a tag's every value, so every
// indexed file is marked as changed (modified_at 0) as in 0015: the next scan
// reads them all again. Self-contained, so it can take any number when merged.
const mGenreTags = `
ALTER TABLE \`tracks\` ADD \`genres\` text;
--> statement-breakpoint
UPDATE \`tracks\` SET \`modified_at\` = 0;
`;

// Files Wave must delete (\`schema.ts\`'s \`fileDeletions\`): a quality replacement's old file.
const mFileDeletions = `
CREATE TABLE \`file_deletions\` (
	\`path\` text PRIMARY KEY NOT NULL,
	\`recorded_at\` integer NOT NULL
);
`;

// A playlist image's original photo and framing (\`schema.ts\`'s \`imageOriginalPath\`),
// for Adjust Image. Self-contained, so it can take any number when merged.
const mPlaylistImageOriginals = `
ALTER TABLE \`playlists\` ADD \`image_original_path\` text;
--> statement-breakpoint
ALTER TABLE \`playlists\` ADD \`image_framing\` text;
`;

// The candidate catalog (\`schema.ts\`'s \`candidateSongs\`, \`candidateRadios\`): the songs
// radios and artist pages brought, and which radios. Self-contained, so it can take any
// number when merged.
const mCandidateCatalog = `
CREATE TABLE \`candidate_songs\` (
	\`video_id\` text PRIMARY KEY NOT NULL,
	\`song\` text NOT NULL,
	\`first_seen_at\` integer NOT NULL,
	\`last_seen_at\` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX \`candidate_songs_last_seen_idx\` ON \`candidate_songs\` (\`last_seen_at\`);
--> statement-breakpoint
CREATE TABLE \`candidate_radios\` (
	\`video_id\` text NOT NULL,
	\`seed_key\` text NOT NULL,
	\`seed_name\` text NOT NULL,
	\`last_seen_at\` integer NOT NULL,
	PRIMARY KEY(\`video_id\`, \`seed_key\`),
	FOREIGN KEY (\`video_id\`) REFERENCES \`candidate_songs\`(\`video_id\`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX \`candidate_radios_seed_idx\` ON \`candidate_radios\` (\`seed_key\`);
--> statement-breakpoint
CREATE INDEX \`candidate_radios_last_seen_idx\` ON \`candidate_radios\` (\`last_seen_at\`);
`;

const mPlaylistRecommendationFeedback = `
CREATE TABLE \`playlist_recommendation_feedback\` (
  \`playlist_id\` integer NOT NULL REFERENCES \`playlists\`(\`id\`) ON DELETE CASCADE,
  \`offer_key\` text NOT NULL,
  \`track\` text NOT NULL,
  \`value\` integer NOT NULL CHECK (\`value\` IN (-1, 1)),
  \`created_at\` integer NOT NULL,
  PRIMARY KEY (\`playlist_id\`, \`offer_key\`)
);
`;

const mRecordingTitles = `ALTER TABLE tracks ADD COLUMN match_title text;
--> statement-breakpoint
CREATE INDEX tracks_match_title_idx ON tracks(match_title);`;

/**
 * #601: each genre song's sort keys, kept beside the Track so a genre opens
 * on an indexed first page in every sort (Core's `songOrderTerms`, with its
 * nulls as the terms read them). Path and id, the last ties, stay out of the
 * indexes: only duplicates reach them, and paths would triple the indexes'
 * size. Triggers keep the keys for every writer, and count each genre's
 * order changes (a song added, removed, moved, retagged or gone missing) so a
 * paged read never stitches two orders together.
 */
// WITHOUT ROWID keeps id an ordinary indexed value, so composite cursor seeks
// include it even when every preceding key (including a missing path) is tied.
const mGenreOrder = `CREATE TABLE genre_order (
  id integer PRIMARY KEY NOT NULL,
  genre_id integer NOT NULL,
  title_sort text NOT NULL,
  artist_sort text NOT NULL,
  album_sort text NOT NULL,
  album_id integer NOT NULL,
  disc_number integer NOT NULL,
  track_number integer NOT NULL,
  added_at integer NOT NULL,
  path text NOT NULL
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE genre_order_revisions (
  genre_id integer PRIMARY KEY NOT NULL,
  revision integer NOT NULL
);
--> statement-breakpoint
INSERT INTO genre_order
  SELECT t.id, t.genre_id, t.title_sort, a.sort, b.title_sort, t.album_id,
    coalesce(t.disc_number, 1), coalesce(t.track_number, 9007199254740991), t.added_at, coalesce(t.path, '')
  FROM tracks t JOIN artists a ON a.id = t.artist_id JOIN albums b ON b.id = t.album_id
  WHERE t.genre_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX genre_order_title_asc ON genre_order (genre_id, title_sort, artist_sort, path, id);
--> statement-breakpoint
CREATE INDEX genre_order_title_desc ON genre_order (genre_id, title_sort DESC, artist_sort, path, id);
--> statement-breakpoint
CREATE INDEX genre_order_artist_asc ON genre_order
  (genre_id, artist_sort, album_sort, album_id, disc_number, track_number, title_sort, path, id);
--> statement-breakpoint
CREATE INDEX genre_order_artist_desc ON genre_order
  (genre_id, artist_sort DESC, album_sort, album_id, disc_number, track_number, title_sort, path, id);
--> statement-breakpoint
CREATE INDEX genre_order_album_asc ON genre_order
  (genre_id, album_sort, album_id, disc_number, track_number, title_sort, path, id);
--> statement-breakpoint
CREATE INDEX genre_order_album_desc ON genre_order
  (genre_id, album_sort DESC, album_id, disc_number, track_number, title_sort, path, id);
--> statement-breakpoint
CREATE INDEX genre_order_added_asc ON genre_order (genre_id, added_at, title_sort, artist_sort, path, id);
--> statement-breakpoint
CREATE INDEX genre_order_added_desc ON genre_order
  (genre_id, added_at DESC, title_sort, artist_sort, path, id);
--> statement-breakpoint
CREATE TRIGGER genre_order_track_insert AFTER INSERT ON tracks WHEN NEW.genre_id IS NOT NULL
BEGIN
  INSERT OR REPLACE INTO genre_order
    SELECT NEW.id, NEW.genre_id, NEW.title_sort, a.sort, b.title_sort, NEW.album_id,
      coalesce(NEW.disc_number, 1), coalesce(NEW.track_number, 9007199254740991), NEW.added_at, coalesce(NEW.path, '')
    FROM artists a, albums b WHERE a.id = NEW.artist_id AND b.id = NEW.album_id;
  INSERT INTO genre_order_revisions VALUES (NEW.genre_id, 1)
    ON CONFLICT (genre_id) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER genre_order_track_update
AFTER UPDATE OF genre_id, title_sort, artist_id, album_id, disc_number, track_number, added_at, path
ON tracks
WHEN OLD.genre_id IS NOT NEW.genre_id OR OLD.title_sort IS NOT NEW.title_sort
  OR OLD.artist_id IS NOT NEW.artist_id OR OLD.album_id IS NOT NEW.album_id
  OR OLD.disc_number IS NOT NEW.disc_number OR OLD.track_number IS NOT NEW.track_number
  OR OLD.added_at IS NOT NEW.added_at OR OLD.path IS NOT NEW.path
BEGIN
  DELETE FROM genre_order WHERE id = OLD.id;
  INSERT OR REPLACE INTO genre_order
    SELECT NEW.id, NEW.genre_id, NEW.title_sort, a.sort, b.title_sort, NEW.album_id,
      coalesce(NEW.disc_number, 1), coalesce(NEW.track_number, 9007199254740991), NEW.added_at, coalesce(NEW.path, '')
    FROM artists a, albums b
    WHERE NEW.genre_id IS NOT NULL AND a.id = NEW.artist_id AND b.id = NEW.album_id;
  INSERT INTO genre_order_revisions
    SELECT genre_id, 1 FROM (SELECT OLD.genre_id AS genre_id UNION SELECT NEW.genre_id)
    WHERE genre_id IS NOT NULL
    ON CONFLICT (genre_id) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER genre_order_track_delete AFTER DELETE ON tracks WHEN OLD.genre_id IS NOT NULL
BEGIN
  DELETE FROM genre_order WHERE id = OLD.id;
  INSERT INTO genre_order_revisions VALUES (OLD.genre_id, 1)
    ON CONFLICT (genre_id) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER genre_order_artist_sort AFTER UPDATE OF sort ON artists
WHEN OLD.sort IS NOT NEW.sort
BEGIN
  UPDATE genre_order SET artist_sort = NEW.sort
    WHERE id IN (SELECT id FROM tracks WHERE artist_id = NEW.id);
  INSERT INTO genre_order_revisions
    SELECT DISTINCT genre_id, 1 FROM tracks WHERE artist_id = NEW.id AND genre_id IS NOT NULL
    ON CONFLICT (genre_id) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER genre_order_album_sort AFTER UPDATE OF title_sort ON albums
WHEN OLD.title_sort IS NOT NEW.title_sort
BEGIN
  UPDATE genre_order SET album_sort = NEW.title_sort
    WHERE id IN (SELECT id FROM tracks WHERE album_id = NEW.id);
  INSERT INTO genre_order_revisions
    SELECT DISTINCT genre_id, 1 FROM tracks WHERE album_id = NEW.id AND genre_id IS NOT NULL
    ON CONFLICT (genre_id) DO UPDATE SET revision = revision + 1;
END;`;

const mListeningHistory = `ALTER TABLE play_events ADD COLUMN snapshot text;
--> statement-breakpoint
UPDATE play_events SET snapshot = (
  SELECT json_object(
    'title', coalesce(t.title, json_extract(a.song, '$.title'), 'Unknown song'),
    'artist', coalesce(t.artist_credit, json_extract(a.song, '$.credit'), (
      SELECT group_concat(name, ', ') FROM (
        SELECT artists.name FROM deleted_track_artists d
          JOIN artists ON artists.id = d.artist_id
        WHERE d.track_id = p.track_id ORDER BY d.position
      )), ''),
    'album', coalesce(b.title, json_extract(a.song, '$.album'), retained.title),
    'artworkPath', cover.path,
    'thumbPath', cover.thumb_path
  )
  FROM play_events p
    LEFT JOIN tracks t ON t.id = p.track_id
    LEFT JOIN albums b ON b.id = t.album_id
    LEFT JOIN account_songs a ON a.recording_key = p.recording_key
      AND a.deleted = 0 AND json_valid(a.song)
    LEFT JOIN albums retained ON retained.id = p.album_id
    LEFT JOIN artwork cover ON cover.hash = coalesce(t.artwork_hash, b.artwork_hash, retained.artwork_hash)
  WHERE p.id = play_events.id
);
--> statement-breakpoint
CREATE INDEX play_events_history_idx ON play_events (started_at DESC, id DESC)
  WHERE counted = 1 AND imported_from IS NULL;`;

// Streamed events have video identity; per-track totals keep summing Library events only.
const mStreamedPlays = `
DROP TRIGGER play_totals_insert;
--> statement-breakpoint
DROP TRIGGER play_totals_grow;
--> statement-breakpoint
DROP TRIGGER play_totals_change;
--> statement-breakpoint
DROP TRIGGER play_totals_delete;
--> statement-breakpoint
CREATE TABLE play_events_streamed (
  id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  track_id integer,
  video_id text,
  streamed_song text,
  started_at integer NOT NULL,
  snapshot text,
  listened_ms integer NOT NULL,
  duration_ms integer,
  end_reason text NOT NULL,
  counted integer NOT NULL,
  context_type text,
  context_id text,
  source text DEFAULT 'phone' NOT NULL,
  album_id integer,
  imported_from text,
  recording_key text,
  sync_id text,
  ongoing integer DEFAULT false NOT NULL,
  pushed integer DEFAULT false NOT NULL,
  CONSTRAINT play_events_identity CHECK ((track_id IS NOT NULL) != (video_id IS NOT NULL))
);
--> statement-breakpoint
INSERT INTO play_events_streamed (id, track_id, started_at, snapshot, listened_ms, duration_ms,
  end_reason, counted, context_type, context_id, source, album_id, imported_from, recording_key,
  sync_id, ongoing, pushed)
SELECT id, track_id, started_at, snapshot, listened_ms, duration_ms, end_reason, counted,
  context_type, context_id, source, album_id, imported_from, recording_key, sync_id, ongoing, pushed
FROM play_events;
--> statement-breakpoint
UPDATE sqlite_sequence SET seq = max(seq, (SELECT seq FROM sqlite_sequence WHERE name = 'play_events'))
  WHERE name = 'play_events_streamed';
--> statement-breakpoint
DROP TABLE play_events;
--> statement-breakpoint
ALTER TABLE play_events_streamed RENAME TO play_events;
--> statement-breakpoint
CREATE UNIQUE INDEX play_events_sync_id_unique ON play_events (sync_id);
--> statement-breakpoint
CREATE INDEX play_events_track_idx ON play_events (track_id);
--> statement-breakpoint
CREATE INDEX play_events_video_idx ON play_events (video_id);
--> statement-breakpoint
CREATE INDEX play_events_started_at_idx ON play_events (started_at);
--> statement-breakpoint
CREATE INDEX play_events_pushed_idx ON play_events (pushed);
--> statement-breakpoint
CREATE INDEX play_events_context_idx ON play_events (context_type, context_id, started_at, track_id);
--> statement-breakpoint
CREATE INDEX play_events_history_idx ON play_events (started_at DESC, id DESC)
  WHERE counted = 1 AND imported_from IS NULL;
--> statement-breakpoint
${mPlayTotals
  .slice(mPlayTotals.indexOf("CREATE TRIGGER"))
  .replace(
    "AFTER INSERT ON `play_events` BEGIN",
    "AFTER INSERT ON `play_events` WHEN new.`track_id` IS NOT NULL BEGIN",
  )
  .replaceAll("new.`track_id` = old.`track_id`", "new.`track_id` IS old.`track_id`")}
`;

// Keep snapshot-only account plays before their Library song arrives. Rebuild
// with the existing indexes/triggers, preserving every column and pushed flag.
const mSyncedPlaySnapshots = mStreamedPlays
  .replace(
    "CHECK ((track_id IS NOT NULL) != (video_id IS NOT NULL))",
    `CHECK ((track_id IS NOT NULL AND video_id IS NULL) OR
      (track_id IS NULL AND (video_id IS NOT NULL OR
        (recording_key IS NOT NULL AND snapshot IS NOT NULL))))`,
  )
  .replaceAll("id, track_id, started_at", "id, track_id, video_id, streamed_song, started_at");

/** Sums the streamed plays of `video_id` [video] with recording key [key] into its `streamed_totals` row. */
const streamedTotalsOf = (video: string, key: string) => `
	DELETE FROM streamed_totals WHERE video_id = ${video} AND recording_key = coalesce(${key}, '');
	INSERT INTO streamed_totals (video_id, recording_key, plays, counted_plays, listened_ms,
		counted_listened_ms, last_played_at, last_counted_at)
		SELECT video_id, coalesce(recording_key, ''), count(*), sum(CASE WHEN counted THEN 1 ELSE 0 END),
			sum(listened_ms), sum(CASE WHEN counted THEN listened_ms ELSE 0 END), max(started_at),
			max(CASE WHEN counted THEN started_at END)
		FROM play_events WHERE video_id = ${video} AND coalesce(recording_key, '') = coalesce(${key}, '')
		GROUP BY video_id;`;

// Streamed plays count for the Library song with their video id (or recording
// key), and Home sums them from totals kept as `play_totals` is. Each write
// sums its video's plays again (a few, through the video index).
const mStreamedCounts = `CREATE INDEX tracks_video_idx ON tracks (video_id);
--> statement-breakpoint
CREATE TABLE streamed_totals (
	video_id text NOT NULL,
	recording_key text NOT NULL,
	plays integer NOT NULL,
	counted_plays integer NOT NULL,
	listened_ms integer NOT NULL,
	counted_listened_ms integer NOT NULL,
	last_played_at integer NOT NULL,
	last_counted_at integer,
	PRIMARY KEY (video_id, recording_key)
);
--> statement-breakpoint
INSERT INTO streamed_totals (video_id, recording_key, plays, counted_plays, listened_ms,
	counted_listened_ms, last_played_at, last_counted_at)
	SELECT video_id, coalesce(recording_key, ''), count(*), sum(CASE WHEN counted THEN 1 ELSE 0 END),
		sum(listened_ms), sum(CASE WHEN counted THEN listened_ms ELSE 0 END), max(started_at),
		max(CASE WHEN counted THEN started_at END)
	FROM play_events WHERE video_id IS NOT NULL GROUP BY video_id, coalesce(recording_key, '');
--> statement-breakpoint
CREATE TRIGGER streamed_totals_insert AFTER INSERT ON play_events WHEN new.video_id IS NOT NULL BEGIN
${streamedTotalsOf("new.video_id", "new.recording_key")}
END;
--> statement-breakpoint
CREATE TRIGGER streamed_totals_change
AFTER UPDATE OF video_id, recording_key, started_at, listened_ms, counted ON play_events
WHEN old.video_id IS NOT NULL OR new.video_id IS NOT NULL BEGIN
${streamedTotalsOf("old.video_id", "old.recording_key")}
${streamedTotalsOf("new.video_id", "new.recording_key")}
END;
--> statement-breakpoint
CREATE TRIGGER streamed_totals_delete AFTER DELETE ON play_events WHEN old.video_id IS NOT NULL BEGIN
${streamedTotalsOf("old.video_id", "old.recording_key")}
END;`;

const mQueuePersistence = `ALTER TABLE playback_state ADD COLUMN queue_index integer;
--> statement-breakpoint
ALTER TABLE playback_state ADD COLUMN queue_metadata text;`;

// A play start ends the ongoing play: only ongoing plays (at most a couple) are indexed.
const mOngoingPlays = `CREATE INDEX play_events_ongoing_idx ON play_events (ongoing) WHERE ongoing = 1;`;

const m0045 = `CREATE TABLE follows (
  key text PRIMARY KEY NOT NULL, name text NOT NULL,
  level text NOT NULL, followed_at integer NOT NULL,
  deezer_id integer, yt_browse_id text
);`;

const m0046 = `CREATE TABLE follow_release_cache (key text PRIMARY KEY NOT NULL, releases text NOT NULL, checked_at integer NOT NULL);
--> statement-breakpoint
CREATE TABLE hidden_follow_releases (key text PRIMARY KEY NOT NULL);`;

const m0047 = `
CREATE TABLE follow_show_cache (
  key text PRIMARY KEY NOT NULL,
  attraction_id text NOT NULL,
  country text NOT NULL,
  shows text NOT NULL,
  checked_at integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE notified_follow_shows (id text PRIMARY KEY NOT NULL);
`;

// Follows, hidden releases and notified shows sync with the Wave account (#812): each
// gets Core's SyncRow stamp, made here, waiting to go up. A follow changed when it was
// made; the others, as far as anyone knows, now.
const m0048 = `ALTER TABLE follows ADD COLUMN changed_at integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE follows SET changed_at = followed_at;
--> statement-breakpoint
ALTER TABLE follows ADD COLUMN phone_id text DEFAULT '' NOT NULL;
--> statement-breakpoint
UPDATE follows SET phone_id = (SELECT phone_id FROM phone);
--> statement-breakpoint
ALTER TABLE follows ADD COLUMN deleted integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE follows ADD COLUMN pushed integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE hidden_follow_releases ADD COLUMN changed_at integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE hidden_follow_releases SET changed_at = CAST(strftime('%s', 'now') AS integer) * 1000;
--> statement-breakpoint
ALTER TABLE hidden_follow_releases ADD COLUMN phone_id text DEFAULT '' NOT NULL;
--> statement-breakpoint
UPDATE hidden_follow_releases SET phone_id = (SELECT phone_id FROM phone);
--> statement-breakpoint
ALTER TABLE hidden_follow_releases ADD COLUMN deleted integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE hidden_follow_releases ADD COLUMN pushed integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE notified_follow_shows ADD COLUMN changed_at integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE notified_follow_shows SET changed_at = CAST(strftime('%s', 'now') AS integer) * 1000;
--> statement-breakpoint
ALTER TABLE notified_follow_shows ADD COLUMN phone_id text DEFAULT '' NOT NULL;
--> statement-breakpoint
UPDATE notified_follow_shows SET phone_id = (SELECT phone_id FROM phone);
--> statement-breakpoint
ALTER TABLE notified_follow_shows ADD COLUMN deleted integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE notified_follow_shows ADD COLUMN pushed integer DEFAULT false NOT NULL;`;

const m0049 = `CREATE TABLE streamed_genres (video_id text PRIMARY KEY NOT NULL, genre text);`;

// DJ mood features stay on this phone and follow candidate songs by video id.
const m0065 = `CREATE TABLE dj_mood_features (
  video_id text PRIMARY KEY NOT NULL REFERENCES candidate_songs(video_id) ON DELETE cascade,
  isrc text,
  energy real,
  valence real,
  acousticness real,
  mode integer,
  checked_at integer NOT NULL
);`;

// DJ's moods look Library songs up by their file's ISRC tag (\`schema.ts\`'s
// \`djLibraryMoodFeatures\`). Only a scan can read the tag, so the next one reads every file again.
const m0066 = `ALTER TABLE tracks ADD COLUMN isrc text;
--> statement-breakpoint
CREATE TABLE dj_library_mood_features (
  track_id integer PRIMARY KEY NOT NULL REFERENCES tracks(id) ON DELETE cascade,
  isrc text NOT NULL,
  energy real,
  valence real,
  acousticness real,
  mode integer,
  checked_at integer NOT NULL
);
--> statement-breakpoint
UPDATE tracks SET modified_at = 0 WHERE path IS NOT NULL;`;

// The YT Music entries' video ids (\`schema.ts\`'s \`videoIdIn\`, which queries
// must write exactly so), with whether the entry is removed and its playlist:
// Discover's Magic Queue row reads every playlist's distinct videos in index
// order without parsing each entry's JSON again, and finds the picked ones'
// entries without decoding the rest.
const m0050 = `CREATE INDEX playlist_items_video_idx ON playlist_items ((CASE WHEN json_valid(yt_song)
  THEN json_extract(yt_song, '$.videoId') END), deleted, playlist_id) WHERE yt_song IS NOT NULL;`;
// Voice notes and recordings a scan left out (\`schema.ts\`'s \`skippedFiles\`, #836).
const m0051 = `CREATE TABLE skipped_files (path text PRIMARY KEY NOT NULL, size_bytes integer NOT NULL, modified_at integer NOT NULL);`;

const m0052 = `ALTER TABLE tracks ADD COLUMN release_date text;
--> statement-breakpoint
UPDATE tracks SET modified_at = 0 WHERE path IS NOT NULL;`;

const m0053 = `ALTER TABLE playlist_items ADD COLUMN removed_at integer;`;

// Give pre-video-fallback misses one more search. The migration journal makes
// this a one-time reset; later misses stay unavailable on subsequent starts.
// Removed entries stay in the Graveyard, and Spotify local files aren't searched.
const m0054 = `UPDATE playlist_items SET
  yt_song = json_set(json_remove(yt_song, '$.unavailable'), '$.unsearched', json('true')),
  changed_at = max(changed_at + 1, CAST(strftime('%s', 'now') AS integer) * 1000),
  phone_id = (SELECT phone_id FROM phone),
  pushed = false
WHERE deleted = false AND track_id IS NULL
  AND playlist_id IN (SELECT id FROM playlists WHERE deleted = false)
  AND CASE WHEN json_valid(yt_song) THEN json_extract(yt_song, '$.unavailable') = 'notFound' ELSE false END;`;

// Follow suggestions dismissed on Settings › Followed Artists (#963), by follow
// key, stamped like the follows they sit beside so they can sync.
const m0055 = `CREATE TABLE dismissed_follow_suggestions (
  key text PRIMARY KEY NOT NULL,
  dismissed_at integer NOT NULL,
  changed_at integer NOT NULL,
  phone_id text NOT NULL,
  deleted integer DEFAULT false NOT NULL,
  pushed integer DEFAULT false NOT NULL
);`;

// #982: a playlist entry no longer goes with its Library song (no ON DELETE
// CASCADE on \`track_id\`): a song leaving the Library keeps its entries as
// the entries a song without a file is (Core's \`leavingSongEntry\`), and the
// store deletes the entries of a song whose entries do leave. SQLite can't
// change a foreign key in place, so the table is made again, with its rows
// (ids and the id sequence too), indexes and triggers as they were.
const m0056 = `CREATE TABLE __new_playlist_items (
  id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  sync_id text NOT NULL,
  playlist_id integer NOT NULL,
  track_id integer,
  yt_song text,
  order_key text NOT NULL,
  added_at integer NOT NULL,
  changed_at integer NOT NULL,
  phone_id text NOT NULL,
  deleted integer DEFAULT false NOT NULL,
  pushed integer DEFAULT false NOT NULL,
  removed_at integer,
  FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (track_id) REFERENCES tracks(id) ON UPDATE no action ON DELETE no action,
  CONSTRAINT "playlist_items_one_song" CHECK((track_id IS NULL) <> (yt_song IS NULL))
);
--> statement-breakpoint
INSERT INTO __new_playlist_items (id, sync_id, playlist_id, track_id, yt_song, order_key, added_at,
    changed_at, phone_id, deleted, pushed, removed_at)
  SELECT id, sync_id, playlist_id, track_id, yt_song, order_key, added_at,
    changed_at, phone_id, deleted, pushed, removed_at
  FROM playlist_items
  WHERE playlist_id IN (SELECT id FROM playlists)
    AND (track_id IS NULL OR track_id IN (SELECT id FROM tracks));
--> statement-breakpoint
DELETE FROM sqlite_sequence WHERE name = '__new_playlist_items';
--> statement-breakpoint
INSERT INTO sqlite_sequence (name, seq)
  SELECT '__new_playlist_items', seq FROM sqlite_sequence WHERE name = 'playlist_items';
--> statement-breakpoint
DROP TABLE playlist_items;
--> statement-breakpoint
ALTER TABLE __new_playlist_items RENAME TO playlist_items;
--> statement-breakpoint
CREATE UNIQUE INDEX playlist_items_sync_id_unique ON playlist_items (sync_id);
--> statement-breakpoint
CREATE INDEX playlist_items_playlist_order_idx ON playlist_items (playlist_id, order_key, sync_id);
--> statement-breakpoint
CREATE INDEX playlist_items_track_idx ON playlist_items (track_id);
--> statement-breakpoint
CREATE INDEX playlist_items_changed_at_idx ON playlist_items (changed_at);
--> statement-breakpoint
CREATE INDEX playlist_items_pushed_idx ON playlist_items (pushed);
--> statement-breakpoint
${mUnsearchedTitles.trim()}
--> statement-breakpoint
${m0050}
--> statement-breakpoint
${mPlaylistRevisions
  .slice(
    mPlaylistRevisions.indexOf("CREATE TRIGGER `playlist_items_revise_insert`"),
    mPlaylistRevisions.indexOf("CREATE TRIGGER `tracks_revise_playlists`"),
  )
  .replace(/\s*--> statement-breakpoint\s*$/, "")}`;

// Normalize Volume reads ReplayGain and R128 tags: songs indexed before are read again by the next scan.
const m0057 = `ALTER TABLE tracks ADD COLUMN tag_track_gain real;
--> statement-breakpoint
ALTER TABLE tracks ADD COLUMN tag_track_peak real;
--> statement-breakpoint
ALTER TABLE tracks ADD COLUMN tag_album_gain real;
--> statement-breakpoint
ALTER TABLE tracks ADD COLUMN tag_album_peak real;
--> statement-breakpoint
UPDATE tracks SET modified_at = 0 WHERE path IS NOT NULL;`;

// Normalize Volume's measurements of files without tags, each with the size and modified time of
// the file it was made of. modified_at = 0 stays the scan's re-read sentinel and clears none of it.
const m0058 = `ALTER TABLE tracks ADD COLUMN measured_loudness real;
--> statement-breakpoint
ALTER TABLE tracks ADD COLUMN measured_peak real;
--> statement-breakpoint
ALTER TABLE tracks ADD COLUMN measured_size_bytes integer;
--> statement-breakpoint
ALTER TABLE tracks ADD COLUMN measured_modified_at integer;`;

// Download progress finds unsearched entries and failed searches by title without
// reading the other playlists' stored songs. Matches schema.ts's listedTitleIn.
const m0059 = `CREATE INDEX playlist_items_listed_title_idx ON playlist_items ((CASE WHEN json_valid(yt_song)
  THEN CASE WHEN json_extract(yt_song, '$.videoId') IS NULL
  THEN json_extract(yt_song, '$.title') END END), deleted, playlist_id);`;

// Local-only lyric text and indexed word positions narrow phrase candidates before Core verifies lines.
const m0060 = `CREATE TABLE lyrics_search_index (
  track_id integer PRIMARY KEY NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  lyrics text NOT NULL
);
--> statement-breakpoint
CREATE TABLE lyrics_search_words (
  track_id integer NOT NULL REFERENCES lyrics_search_index(track_id) ON DELETE CASCADE,
  position integer NOT NULL,
  word text NOT NULL,
  PRIMARY KEY (track_id, position)
);
--> statement-breakpoint
CREATE INDEX lyrics_search_word_idx ON lyrics_search_words (word, track_id, position);`;

const m0061 = `CREATE TABLE saved_lyrics_search_index (
  video_id text PRIMARY KEY NOT NULL REFERENCES saved_lyrics(video_id) ON DELETE CASCADE,
  lyrics text NOT NULL
);
--> statement-breakpoint
CREATE TABLE saved_lyrics_search_words (
  video_id text NOT NULL REFERENCES saved_lyrics_search_index(video_id) ON DELETE CASCADE,
  position integer NOT NULL,
  word text NOT NULL,
  PRIMARY KEY (video_id, position)
);
--> statement-breakpoint
CREATE INDEX saved_lyrics_search_word_idx ON saved_lyrics_search_words (word, video_id, position);`;

// Disliked songs, by the identity favorites use (\`schema.ts\`'s \`dislikes\`).
const m0062 = `CREATE TABLE dislikes (
  song_key text PRIMARY KEY NOT NULL,
  title text NOT NULL,
  artists text NOT NULL,
  duration_ms integer,
  disliked_at integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX dislikes_disliked_at_idx ON dislikes (disliked_at);`;

// Dislikes sync with the Wave account (#1286): each gets Core's SyncRow stamp, made
// here when it was disliked, waiting to go up. A removed one stays as a tombstone.
const m0063 = `ALTER TABLE dislikes ADD COLUMN changed_at integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE dislikes SET changed_at = disliked_at;
--> statement-breakpoint
ALTER TABLE dislikes ADD COLUMN phone_id text DEFAULT '' NOT NULL;
--> statement-breakpoint
UPDATE dislikes SET phone_id = (SELECT phone_id FROM phone);
--> statement-breakpoint
ALTER TABLE dislikes ADD COLUMN deleted integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE dislikes ADD COLUMN pushed integer DEFAULT false NOT NULL;
--> statement-breakpoint
CREATE INDEX dislikes_pushed_idx ON dislikes (pushed);`;

// A Wave from before dislikes read past the dislikes other devices had sent and kept the
// cursor after them: the account is pulled from the start once, so they arrive. What the
// Library holds merges row by row, as at a sign-in, so nothing else changes. A migration
// that makes a table sync does the same.
const m0064 = `UPDATE sync_state SET cursor = NULL;`;

const m0067 = `ALTER TABLE playlist_items ADD COLUMN restored_at integer;`;

// A DJ mood lookup that keeps failing is left after \`DJ_MOOD_MAX_FAILURES\` tries in a row (#1449).
const m0070 = `ALTER TABLE dj_mood_features ADD COLUMN failures integer DEFAULT 0 NOT NULL;`;

// #1552: each artist's follow key, so Home's follow cards find the followed artists' albums by
// index instead of reading every artist. Core's `followArtistKey` folds accents, which SQL
// can't, so rows from before stay null until `keyFollowArtists` (after launch) or a save keys them.
const m0072 = `ALTER TABLE artists ADD COLUMN follow_key text;
--> statement-breakpoint
CREATE INDEX artists_follow_key_idx ON artists(follow_key);`;

// #1661: each streamed entry's match title (Core's \`recordingMatchTitle\`), so a download's link
// reads only the entries its songs can be instead of every one. Core's normalisation folds accents,
// which SQL can't, so rows from before stay null until \`keyPlaylistMatchTitles\` keys them in slices
// after launch; the column add and the index over null keys stay cheap on a large Library. The
// trigger clears a title a writer left stale (\`yt_song\` took another title without it), and a
// null title is read as unkeyed, so no writer can make a link miss.
const m0073 = `ALTER TABLE playlist_items ADD COLUMN match_title text;
--> statement-breakpoint
CREATE INDEX playlist_items_match_title_idx ON playlist_items (match_title) WHERE yt_song IS NOT NULL;
--> statement-breakpoint
CREATE TRIGGER playlist_items_match_title_stale AFTER UPDATE OF yt_song ON playlist_items
WHEN NEW.match_title IS NOT NULL AND NEW.match_title IS OLD.match_title
  AND (CASE WHEN json_valid(NEW.yt_song) THEN json_extract(NEW.yt_song, '$.title') END)
    IS NOT (CASE WHEN json_valid(OLD.yt_song) THEN json_extract(OLD.yt_song, '$.title') END)
BEGIN
  UPDATE playlist_items SET match_title = NULL WHERE id = NEW.id;
END;`;

// When each saved Look last changed (\`schema.ts\`'s \`lookChanges\`); the Looks stay in the key-value store.
// Looks start to sync here, and a Wave from before read past the Looks other phones had sent:
// the account is pulled from the start once, as in 0064.
const m0074 = `CREATE TABLE look_changes (
  id text PRIMARY KEY NOT NULL,
  changed_at integer NOT NULL,
  phone_id text NOT NULL,
  deleted integer DEFAULT false NOT NULL,
  pushed integer DEFAULT false NOT NULL,
  published integer DEFAULT false NOT NULL
);
--> statement-breakpoint
UPDATE sync_state SET cursor = NULL;`;

// Favorites without a file (\`schema.ts\`'s \`favoritesWithoutFile\`) replace the
// pending favorites: each becomes one under its video, waiting to go up to the Wave account.
const m0075 = `CREATE TABLE \`favorites_without_file\` (
	\`favorite_id\` text PRIMARY KEY NOT NULL,
	\`song\` text NOT NULL,
	\`added_at\` integer NOT NULL,
	\`changed_at\` integer NOT NULL,
	\`phone_id\` text NOT NULL,
	\`deleted\` integer DEFAULT false NOT NULL,
	\`pushed\` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE INDEX \`favorites_without_file_added_at_idx\` ON \`favorites_without_file\` (\`added_at\`);
--> statement-breakpoint
CREATE INDEX \`favorites_without_file_pushed_idx\` ON \`favorites_without_file\` (\`pushed\`);
--> statement-breakpoint
INSERT INTO \`favorites_without_file\` (\`favorite_id\`, \`song\`, \`added_at\`, \`changed_at\`, \`phone_id\`)
SELECT 'yt:' || \`video_id\`,
	json_object(
		'videoId', \`video_id\`,
		'title', \`title\`,
		'artists', CASE WHEN json_valid(\`artists\`) AND json_type(\`artists\`) = 'array'
			THEN json(\`artists\`) ELSE json_array() END,
		'album', NULL,
		'albumId', NULL,
		'durationMs', \`duration_ms\`,
		'artworkUrl', NULL,
		'explicit', json('false')
	),
	\`added_at\`, \`added_at\`, (SELECT \`phone_id\` FROM \`phone\`)
FROM \`pending_favorites\`;
--> statement-breakpoint
DROP TABLE \`pending_favorites\`;`;

const m0068 = `ALTER TABLE playlist_items ADD COLUMN added_by text;
--> statement-breakpoint
ALTER TABLE playlist_items ADD COLUMN library_entry text;
--> statement-breakpoint
CREATE TABLE collaborations (
  playlist_sync_id text PRIMARY KEY NOT NULL,
  owned integer NOT NULL,
  owner_account_id text,
  members text NOT NULL,
  cursor text,
  unseen integer DEFAULT false NOT NULL,
  invite_url text,
  invite_expires_at integer
);
--> statement-breakpoint
CREATE TABLE private_copy_notices (
  playlist_id integer PRIMARY KEY NOT NULL REFERENCES playlists(id) ON DELETE CASCADE
);`;

// A music video downloaded as a song whose album Deezer answered it doesn't have (#1952):
// Fix Song asks no more. Null: not asked yet, or the lookup failed.
const m0076 = `ALTER TABLE \`tracks\` ADD \`video_album_lookup\` text;`;

// The account's invites to collaborative playlists, as its last sync pulled them (#1977).
const m0077 = `
CREATE TABLE received_invites (
  playlist_sync_id text PRIMARY KEY NOT NULL,
  invite text NOT NULL,
  created_at integer NOT NULL
);`;

// Genre classifications per recording, their sources' answers and their copies (#2104).
const m0078 = `
CREATE TABLE genre_classifications (
  recording text PRIMARY KEY NOT NULL,
  rules text NOT NULL,
  outcome text NOT NULL,
  reason text NOT NULL,
  genres text NOT NULL,
  style text,
  evidence text NOT NULL,
  shown text,
  decided_at integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE genre_source_answers (
  recording text NOT NULL,
  source text NOT NULL,
  version text NOT NULL,
  answer text NOT NULL,
  checked_at integer NOT NULL,
  PRIMARY KEY (recording, source)
);
--> statement-breakpoint
CREATE TABLE genre_copies (
  copy text PRIMARY KEY NOT NULL,
  recording text NOT NULL
);
--> statement-breakpoint
CREATE INDEX genre_copies_recording_idx ON genre_copies (recording);`;

// Invalidate verification even for an interrupted scan or an edit outside the scan.
// Changes to unrelated metadata (artwork, plays, titles) leave the stamp alone.
const creditTriggers = (table: string, columns: string[]) => {
  const changed = columns.map((column) => `old.${column} IS NOT new.${column}`).join(" OR ");
  return ["INSERT", "DELETE", "UPDATE"]
    .map(
      (event) =>
        `CREATE TRIGGER credit_${table}_${event} AFTER ${event} ON ${table}
      ${event === "UPDATE" ? `WHEN ${changed}` : ""}
      BEGIN UPDATE credit_revision SET revision = revision + 1; END;`,
    )
    .join("\n--> statement-breakpoint\n");
};

const m0079 = `
CREATE INDEX play_events_recent_idx ON play_events (started_at DESC, id DESC) WHERE imported_from IS NULL;
--> statement-breakpoint
CREATE TABLE credit_revision (revision integer NOT NULL, verified integer);
--> statement-breakpoint
INSERT INTO credit_revision VALUES (0, NULL);
--> statement-breakpoint
${creditTriggers("tracks", ["id", "artist_credit", "artist_credits"])}
--> statement-breakpoint
${creditTriggers("albums", ["id", "album_artist_credit", "album_artist_credits"])}
--> statement-breakpoint
${creditTriggers("artists", ["id", "key", "name"])}
--> statement-breakpoint
${creditTriggers("track_artists", ["track_id", "artist_id", "position"])}
--> statement-breakpoint
${creditTriggers("album_artists", ["album_id", "artist_id", "position"])}`;
// A video only links exact copies to a unique tag. It is never sent as an ISRC.
const catalogLibrarySound = `SELECT t.video_id,json_extract(p.evidence,'$.energy.value') AS energy,
  json_extract(p.evidence,'$.valence.value') AS valence,
  json_extract(p.evidence,'$.acousticness.value') AS acousticness,
  json_extract(p.evidence,'$.mode.value') AS mode
FROM sound_video_copies t JOIN library_sound_identity i ON i.id=t.id
JOIN sound_profiles p ON p.recording=i.recording
WHERE NOT EXISTS (SELECT 1 FROM dj_mood_features f WHERE f.video_id=t.video_id AND f.energy IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM sound_video_copies other
    WHERE other.video_id=t.video_id AND other.isrc <> i.code)
GROUP BY t.video_id HAVING count(DISTINCT i.recording)=1 AND energy IS NOT NULL
  AND acousticness IS NOT NULL AND valence IS NOT NULL AND mode IN (0,1)`;
const m0080 = `
CREATE VIEW library_sound_identity AS
SELECT id, path, video_id, code, json_array(code,title,artist_credit,duration_ms) AS recording FROM (
  SELECT t.*, coalesce(t.isrc, CASE WHEN t.video_id <> '' AND t.duration_ms > 0 THEN (
    SELECT min(s.isrc) FROM tracks s
    WHERE s.video_id=t.video_id AND s.title=t.title AND s.artist_credit=t.artist_credit
      AND s.duration_ms=t.duration_ms
    HAVING count(DISTINCT s.isrc)=1
  ) END) AS code FROM tracks t
);
--> statement-breakpoint
CREATE TABLE sound_profiles (
  recording text PRIMARY KEY NOT NULL,
  evidence text NOT NULL,
  checked_at integer NOT NULL,
  failures integer NOT NULL DEFAULT 0,
  attempts integer NOT NULL DEFAULT 0
);
--> statement-breakpoint
INSERT OR IGNORE INTO sound_profiles(recording,evidence,checked_at)
SELECT i.recording,json_object(
  'energy',json(CASE WHEN f.energy IS NOT NULL THEN json_object('value',f.energy,'source','dj-library','confidence','isrc','at',f.checked_at,'version',1) END),
  'valence',json(CASE WHEN f.valence IS NOT NULL THEN json_object('value',f.valence,'source','dj-library','confidence','isrc','at',f.checked_at,'version',1) END),
  'acousticness',json(CASE WHEN f.acousticness IS NOT NULL THEN json_object('value',f.acousticness,'source','dj-library','confidence','isrc','at',f.checked_at,'version',1) END),
  'mode',json(CASE WHEN f.mode IS NOT NULL THEN json_object('value',f.mode,'source','dj-library','confidence','isrc','at',f.checked_at,'version',1) END)
),f.checked_at FROM dj_library_mood_features f
JOIN library_sound_identity i ON i.id=f.track_id AND i.code=f.isrc
ORDER BY f.energy IS NULL, f.checked_at DESC;
--> statement-breakpoint
CREATE VIEW sound_video_copies AS
SELECT t.id,t.video_id,t.isrc FROM tracks t JOIN candidate_songs c USING(video_id)
WHERE t.video_id<>'' AND CASE WHEN json_valid(c.song) THEN
    json_extract(c.song,'$.title')=t.title
    AND (SELECT group_concat(value, ', ') FROM json_each(c.song,'$.artists'))=t.artist_credit
    AND t.duration_ms>0 AND abs(json_extract(c.song,'$.durationMs')-t.duration_ms)<=3000
  END;
--> statement-breakpoint
CREATE VIEW library_video_sound AS
SELECT t.id, f.energy, f.acousticness, f.valence, f.mode, f.checked_at
FROM dj_mood_features f JOIN sound_video_copies t USING(video_id)
WHERE f.energy IS NOT NULL AND f.acousticness IS NOT NULL AND f.valence IS NOT NULL
  AND f.mode IN (0,1) AND (t.isrc IS NULL OR f.isrc IS NULL OR t.isrc=f.isrc);
--> statement-breakpoint
CREATE VIEW stream_library_sound AS
${catalogLibrarySound};`;

// Old stream hits lack the identity checks needed to share them with a download.
const m0081 = `
DELETE FROM dj_mood_features WHERE energy IS NOT NULL OR valence IS NOT NULL
  OR acousticness IS NOT NULL OR mode IS NOT NULL;
--> statement-breakpoint
ALTER TABLE dj_mood_features ADD COLUMN evidence text;`;

// Verified playback identities survive removal of a download. Candidate pages keep their own identity.
const m0082 = `
CREATE TABLE sound_streams (video_id text PRIMARY KEY NOT NULL, recording text NOT NULL);
--> statement-breakpoint
CREATE VIEW verified_sound_streams AS
SELECT s.rowid AS stream_id,s.video_id,s.recording,json_extract(s.recording,'$[0]') AS code
FROM sound_streams s
WHERE NOT EXISTS (SELECT 1 FROM candidate_songs c WHERE c.video_id=s.video_id)
  AND NOT EXISTS (SELECT 1 FROM tracks t WHERE t.video_id=s.video_id AND
    (t.title IS NOT json_extract(s.recording,'$[1]')
     OR t.artist_credit IS NOT json_extract(s.recording,'$[2]')
     OR t.duration_ms IS NOT json_extract(s.recording,'$[3]')
     OR t.isrc IS NOT json_extract(s.recording,'$[0]')));
--> statement-breakpoint
CREATE VIEW sound_lookup_identity AS
SELECT * FROM library_sound_identity
UNION ALL
SELECT -stream_id AS id,NULL AS path,video_id,code,recording FROM verified_sound_streams s
WHERE NOT EXISTS (SELECT 1 FROM tracks t WHERE t.video_id=s.video_id);
--> statement-breakpoint
CREATE VIEW catalog_library_sound AS
${catalogLibrarySound};
--> statement-breakpoint
DROP VIEW stream_library_sound;
--> statement-breakpoint
CREATE VIEW stream_library_sound AS
SELECT * FROM catalog_library_sound
UNION ALL SELECT s.video_id,json_extract(p.evidence,'$.energy.value'),
  json_extract(p.evidence,'$.valence.value'),json_extract(p.evidence,'$.acousticness.value'),
  json_extract(p.evidence,'$.mode.value')
FROM verified_sound_streams s JOIN sound_profiles p USING(recording);`;

const m0083 = `
CREATE TABLE release_answers (
  key text PRIMARY KEY NOT NULL,
  date text,
  source text NOT NULL,
  retry_at integer,
  version integer
);
`;

const m0084 = "DROP TABLE streamed_songs;";

// A deleted song's plays kept their credits only while each artist stayed in the Library:
// deleting an artist's last songs (to download them again) took the credits with it, and the
// album its plays kept too. Each now waits under its artist's or album's key, and goes back to
// the artist or album that comes back with that key (#2464). A deleted song whose album left
// now counts for its artists alone, so the kept totals credit every deleted song again.
const m0085 = `
CREATE TABLE \`left_artist_credits\` (
	\`track_id\` integer NOT NULL,
	\`position\` integer NOT NULL,
	\`artist_key\` text NOT NULL,
	PRIMARY KEY(\`track_id\`, \`position\`)
);
--> statement-breakpoint
CREATE INDEX \`left_artist_credits_key_idx\` ON \`left_artist_credits\` (\`artist_key\`);
--> statement-breakpoint
CREATE TABLE \`left_albums\` (
	\`id\` integer PRIMARY KEY NOT NULL,
	\`key\` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX \`left_albums_key_idx\` ON \`left_albums\` (\`key\`);
--> statement-breakpoint
CREATE INDEX \`play_events_album_idx\` ON \`play_events\` (\`album_id\`) WHERE \`album_id\` IS NOT NULL;
--> statement-breakpoint
CREATE TRIGGER park_artist_credits BEFORE DELETE ON artists BEGIN
  INSERT OR IGNORE INTO left_artist_credits (track_id, position, artist_key)
    SELECT track_id, position, old.key FROM deleted_track_artists WHERE artist_id = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER restore_artist_credits AFTER INSERT ON artists
WHEN EXISTS (SELECT 1 FROM left_artist_credits WHERE artist_key = new.key) BEGIN
  INSERT OR IGNORE INTO deleted_track_artists (track_id, artist_id, position)
    SELECT track_id, new.id, position FROM left_artist_credits WHERE artist_key = new.key;
  DELETE FROM left_artist_credits WHERE artist_key = new.key;
END;
--> statement-breakpoint
CREATE TRIGGER park_album AFTER DELETE ON albums
WHEN EXISTS (SELECT 1 FROM play_events WHERE album_id = old.id) BEGIN
  INSERT OR REPLACE INTO left_albums (id, key) VALUES (old.id, old.key);
END;
--> statement-breakpoint
CREATE TRIGGER restore_album AFTER INSERT ON albums
WHEN EXISTS (SELECT 1 FROM left_albums WHERE key = new.key) BEGIN
  UPDATE play_events SET album_id = new.id
    WHERE album_id IN (SELECT id FROM left_albums WHERE key = new.key);
  DELETE FROM left_albums WHERE key = new.key;
END;
--> statement-breakpoint
UPDATE played_songs SET state = 1 WHERE state = 2 AND track_id IS NOT NULL
  AND track_id NOT IN (SELECT id FROM tracks);
`;

// The lyrics indexes keep synced lyrics as LRC, so a Lyrics result knows when its line is sung.
// Rows written before stay searchable at version 0 until the background fill reads them again.
const m0089 = `ALTER TABLE lyrics_search_index ADD COLUMN version integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE saved_lyrics_search_index ADD COLUMN version integer NOT NULL DEFAULT 0;`;

// A release lookup keeps the Deezer artist it found, for artists not followed too (#2423).
const m0090 = `ALTER TABLE follow_release_cache ADD COLUMN deezer_id integer;`;

const m0091 = `DELETE FROM preference_changes WHERE key IN ('settings.bestQuality','settings.bestQuality.pulled');`;

// What kind of video a download is (`schema.ts`'s `tracks.video_type`, #2479), recorded from
// now on. A music video downloaded before is inferred once, per phone (Core's
// `inferredTrackVideoType`): a file with a video id under "Unknown Album" that no Deezer
// answer gave an album (`albumlessSql`'s `video`). Playlist entries need no pass: the songs
// the official music video fallback matched have kept YouTube Music's type since it came (#954).
const m0092 = `ALTER TABLE tracks ADD COLUMN video_type text;
--> statement-breakpoint
UPDATE tracks SET video_type = 'video'
WHERE video_id IS NOT NULL AND video_album_lookup IS NULL
  AND album_id IN (SELECT id FROM albums WHERE title = 'Unknown Album');`;

// The searches for music videos' originals (`schema.ts`'s `video_originals`, #2480): what each
// found, or when it found nothing, so counting reads the index only and a miss waits 30 days.
const m0093 = `CREATE TABLE video_originals (
  video_id text PRIMARY KEY NOT NULL,
  searched_at integer NOT NULL,
  original text
);`;

// Smart Crossfade's two local windows. The analyser owns the versioned result format.
const m0094 = `CREATE TABLE beat_edges (
  track_id integer NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  tail integer NOT NULL,
  size_bytes integer NOT NULL,
  modified_at integer NOT NULL,
  method integer NOT NULL,
  result text NOT NULL,
  PRIMARY KEY (track_id, tail)
);`;

// Recognized songs, this phone only (\`schema.ts\`'s \`recognizedSongs\`).
const m0095 = `CREATE TABLE \`recognized_songs\` (
	\`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	\`recognized_at\` integer NOT NULL,
	\`match\` text NOT NULL,
	\`track_id\` integer
);
--> statement-breakpoint
CREATE INDEX \`recognized_songs_recognized_at_idx\` ON \`recognized_songs\` (\`recognized_at\`);`;

// Collaborative playlists' deletes held while Undo shows (`schema.ts`'s `heldPlaylistDeletes`).
const m0096 = `CREATE TABLE held_playlist_deletes (
  playlist_id integer PRIMARY KEY NOT NULL REFERENCES playlists(id) ON DELETE CASCADE
);`;

// Deleted songs left their genre copies behind (#2642); `deleteTracks` takes them along now.
const m0097 = `DELETE FROM genre_copies WHERE substr(copy, 1, 6) = 'track:'
  AND CAST(substr(copy, 7) AS integer) NOT IN (SELECT id FROM tracks);`;

// The results opened from Search, in its recent searches (`schema.ts`'s `openedResults`).
const m0099 = `CREATE TABLE \`opened_results\` (
	\`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	\`result\` text NOT NULL,
	\`opened_at\` integer NOT NULL
);`;

const m0100 = `CREATE TABLE queue_songs (
	track_id text PRIMARY KEY NOT NULL,
	details text NOT NULL
);`;

// The duplicate check left a merged song's own song behind (#2650): its step merges those a merge
// left traces of (`duplicateSongs.ts`). A migration needs a statement: this one changes nothing.
const m0101 = `DELETE FROM songs WHERE 0;`;

// Stars of files whose song another phone took out of the account went up without the song
// (#2649), so a phone that never had it shows no favorite: they go up again, carrying it now
// (`syncRows.ts`'s `starRows`), from a phone with the file and from the one that last changed the
// star, stamped just after their last change so a later unstar wins. Playlist entries of those
// files waited in the same way (#2648), and go up again as `resendEntriesOf` sends them.
const m0102 = `UPDATE song_stars SET changed_at = changed_at + 1,
  phone_id = (SELECT phone_id FROM phone), pushed = 0
WHERE NOT deleted AND pushed AND (song_id IN (
  SELECT f.song_id FROM account_songs AS a JOIN tracks AS t ON t.recording_key = a.recording_key
  JOIN song_files AS f ON f.track_id = t.id WHERE a.deleted AND t.path IS NOT NULL)
  OR (phone_id = (SELECT phone_id FROM phone)
    AND sync_id IN (SELECT recording_key FROM account_songs WHERE deleted)));
--> statement-breakpoint
UPDATE playlist_items SET changed_at = changed_at + 1,
  phone_id = (SELECT phone_id FROM phone), pushed = 0
WHERE NOT deleted AND pushed AND track_id IN (
  SELECT t.id FROM account_songs AS a JOIN tracks AS t ON t.recording_key = a.recording_key
  WHERE a.deleted AND t.path IS NOT NULL)
  AND playlist_id IN (SELECT id FROM playlists
    WHERE sync_id NOT IN (SELECT playlist_sync_id FROM collaborations));`;

// #2735: each streamed video's release answer key (\`schema.ts\`'s \`releaseVideos\`), filled in pages
// by the release date lookup. An entry whose stored song changes in place is keyed again.
const m0103 = `CREATE TABLE release_videos (
  video_id text PRIMARY KEY NOT NULL,
  entry_id integer NOT NULL,
  key text,
  typed_key text
);
--> statement-breakpoint
CREATE TRIGGER release_videos_stale AFTER UPDATE OF yt_song ON playlist_items
WHEN NEW.yt_song IS NOT OLD.yt_song
BEGIN
  DELETE FROM release_videos WHERE entry_id = NEW.id AND video_id =
    (CASE WHEN json_valid(OLD.yt_song) THEN json_extract(OLD.yt_song, '$.videoId') END);
END;`;

// #2712: how many times in a row a song's release date requests failed.
const m0104 = `ALTER TABLE release_answers ADD failures integer;`;

// Images removed from playlists while Undo shows (`schema.ts`'s `removedPlaylistImages`).
const m0106 = `CREATE TABLE removed_playlist_images (
  id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  playlist_id integer NOT NULL,
  image_path text,
  image_thumb_path text,
  image_original_path text,
  image_framing text
);`;

// #3024: immutable ordered Playlist Timeline snapshots, complete baselines, and private hiding.
const m0115 = `CREATE TABLE playlist_timeline_actions (
  id text PRIMARY KEY NOT NULL,
  playlist_id integer NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  sequence integer NOT NULL,
  at integer NOT NULL,
  kind text NOT NULL,
  author_id text,
  complete integer NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE INDEX playlist_timeline_actions_playlist_at_idx ON playlist_timeline_actions (playlist_id, at);
--> statement-breakpoint
CREATE INDEX playlist_timeline_actions_sequence_idx ON playlist_timeline_actions (playlist_id, sequence);
--> statement-breakpoint
CREATE TABLE playlist_timeline_items (
  id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  action_id text NOT NULL REFERENCES playlist_timeline_actions(id) ON DELETE CASCADE,
  side text NOT NULL,
  position integer NOT NULL,
  entry_sync_id text NOT NULL,
  song_json text NOT NULL
);
--> statement-breakpoint
CREATE INDEX playlist_timeline_items_action_side_idx ON playlist_timeline_items (action_id, side, position);
--> statement-breakpoint
CREATE TABLE playlist_timeline_hidden (
  playlist_sync_id text NOT NULL,
  action_id text NOT NULL REFERENCES playlist_timeline_actions(id) ON DELETE CASCADE,
  account_id text NOT NULL,
  hidden_at integer NOT NULL,
  PRIMARY KEY (playlist_sync_id, action_id, account_id)
);
--> statement-breakpoint
INSERT INTO playlist_timeline_actions (id, playlist_id, sequence, at, kind, author_id, complete)
SELECT 'baseline:' || p.sync_id, p.id, 0, p.created_at, 'baseline', NULL, 1
FROM playlists p WHERE p.deleted = 0;
--> statement-breakpoint
INSERT INTO playlist_timeline_items (action_id, side, position, entry_sync_id, song_json)
SELECT 'baseline:' || playlist_sync_id, 'after', position, entry_id, song_json
FROM (${timelineSnapshotRows});
--> statement-breakpoint
INSERT INTO playlist_timeline_actions (id, playlist_id, sequence, at, kind, author_id, complete)
SELECT 'legacy:' || pi.sync_id, pi.playlist_id,
  row_number() OVER (PARTITION BY pi.playlist_id ORDER BY pi.removed_at, pi.sync_id),
  pi.removed_at, 'legacy', NULL, 0
FROM playlist_items pi WHERE pi.deleted = 1 AND pi.removed_at IS NOT NULL;`;

// #2809: Wikidata's answer per artist, and the artist of each recording's answers and decision.
const m0107 = `ALTER TABLE genre_source_answers ADD artist text;
--> statement-breakpoint
CREATE INDEX genre_source_answers_artist_idx ON genre_source_answers (artist);
--> statement-breakpoint
ALTER TABLE genre_classifications ADD artist text;
--> statement-breakpoint
CREATE INDEX genre_classifications_artist_idx ON genre_classifications (artist);
--> statement-breakpoint
CREATE TABLE genre_artist_answers (
  catalogue text NOT NULL,
  artist_id integer NOT NULL,
  source text NOT NULL,
  answer text NOT NULL,
  PRIMARY KEY (catalogue, artist_id, source)
);`;

// Timeline actions are immutable, so an accepted marker avoids uploading each snapshot on every cycle.
const m0116 = `ALTER TABLE playlist_timeline_actions ADD COLUMN pushed integer NOT NULL DEFAULT 0;`;
const m0117 = `ALTER TABLE playlist_timeline_hidden ADD COLUMN hidden integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE playlist_timeline_hidden ADD COLUMN changed_at integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE playlist_timeline_hidden ADD COLUMN phone_id text NOT NULL DEFAULT '';`;
const m0118 = `ALTER TABLE playlist_timeline_hidden ADD COLUMN pushed integer NOT NULL DEFAULT 0;`;
const m0119 = `CREATE TABLE playlist_timeline_cursors (
  playlist_sync_id text PRIMARY KEY NOT NULL,
  cursor text NOT NULL DEFAULT '0'
);`;

// Keep foreign-key checks on artwork removal local to the referenced rows.
const m0121 = `CREATE INDEX tracks_artwork_ref ON tracks(artwork_hash) WHERE artwork_hash IS NOT NULL;
--> statement-breakpoint
CREATE INDEX albums_artwork_ref ON albums(artwork_hash) WHERE artwork_hash IS NOT NULL;
--> statement-breakpoint
CREATE INDEX artists_artwork_ref ON artists(artwork_hash) WHERE artwork_hash IS NOT NULL;`;

// The entry may already have been restored. Its marker still identifies the original removal.
const m0120 = `INSERT INTO playlist_timeline_items (action_id, side, position, entry_sync_id, song_json)
SELECT 'legacy:' || entry_id, 'before', 0, entry_id, song_json FROM (${legacySnapshotRows});`;

// #2812: the genre each Library song has beside its own, confirmed or probable, and the one
// Library Health offers in its place.
const m0108 = `CREATE TABLE track_genre_decisions (
  track_id integer PRIMARY KEY NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  recording text NOT NULL,
  rules text NOT NULL,
  own text,
  genre_key text,
  genre text,
  confirmed integer NOT NULL,
  origin text,
  replaces_tag integer NOT NULL,
  offer text,
  artist text
);
--> statement-breakpoint
CREATE INDEX track_genre_decisions_genre_idx ON track_genre_decisions (genre_key, track_id);
--> statement-breakpoint
CREATE INDEX track_genre_decisions_recording_idx ON track_genre_decisions (recording);
--> statement-breakpoint
CREATE INDEX track_genre_decisions_artist_idx ON track_genre_decisions (artist);`;

/**
 * #2813: a genre's order also holds the songs that have it beside their own genre
 * (`track_genre_decisions`). `genre_filings` is the one place that says where a song is filed: the
 * triggers copy its rows into the order, so a genre still opens on one index seek. A decision counts only while the song has the genres it was made with,
 * and every change to the order counts in its genre's revision by itself. A Library updating from a
 * release has no decisions yet (0108), so the order is filled from the songs' own genres. 0110
 * (`brazilianFunkMigration.ts`) replaces the view and the triggers that read it.
 */
const m0109 = `DROP TRIGGER genre_order_track_insert;
--> statement-breakpoint
DROP TRIGGER genre_order_track_update;
--> statement-breakpoint
DROP TRIGGER genre_order_track_delete;
--> statement-breakpoint
DROP TRIGGER genre_order_artist_sort;
--> statement-breakpoint
DROP TRIGGER genre_order_album_sort;
--> statement-breakpoint
DROP TABLE genre_order;
--> statement-breakpoint
CREATE TABLE genre_order (
  id integer NOT NULL,
  genre_id integer NOT NULL,
  title_sort text NOT NULL,
  artist_sort text NOT NULL,
  album_sort text NOT NULL,
  album_id integer NOT NULL,
  disc_number integer NOT NULL,
  track_number integer NOT NULL,
  added_at integer NOT NULL,
  path text NOT NULL,
  PRIMARY KEY (id, genre_id)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE VIEW genre_filings AS
  SELECT t.id AS id, t.genre_id AS genre_id, t.title_sort AS title_sort, a.sort AS artist_sort,
    b.title_sort AS album_sort, t.album_id AS album_id, coalesce(t.disc_number, 1) AS disc_number,
    coalesce(t.track_number, 9007199254740991) AS track_number, t.added_at AS added_at,
    coalesce(t.path, '') AS path
  FROM tracks t JOIN artists a ON a.id = t.artist_id JOIN albums b ON b.id = t.album_id
  WHERE t.genre_id IS NOT NULL
  UNION ALL
  SELECT t.id, g.id, t.title_sort, a.sort, b.title_sort, t.album_id, coalesce(t.disc_number, 1),
    coalesce(t.track_number, 9007199254740991), t.added_at, coalesce(t.path, '')
  FROM track_genre_decisions d JOIN genres g ON g.key = d.genre_key
    JOIN tracks t ON t.id = d.track_id
    JOIN artists a ON a.id = t.artist_id JOIN albums b ON b.id = t.album_id
    LEFT JOIN genres own ON own.id = t.genre_id
  WHERE d.own IS coalesce(t.genres, own.name) AND g.id IS NOT t.genre_id;
--> statement-breakpoint
INSERT INTO genre_order SELECT * FROM genre_filings;
--> statement-breakpoint
CREATE INDEX genre_order_song ON genre_order (genre_id, id);
--> statement-breakpoint
CREATE INDEX genre_order_title_asc ON genre_order
  (genre_id, title_sort, artist_sort, path, id);
--> statement-breakpoint
CREATE INDEX genre_order_title_desc ON genre_order
  (genre_id, title_sort DESC, artist_sort, path, id);
--> statement-breakpoint
CREATE INDEX genre_order_artist_asc ON genre_order
  (genre_id, artist_sort, album_sort, album_id, disc_number, track_number, title_sort, path, id);
--> statement-breakpoint
CREATE INDEX genre_order_artist_desc ON genre_order
  (genre_id, artist_sort DESC, album_sort, album_id, disc_number, track_number, title_sort, path, id);
--> statement-breakpoint
CREATE INDEX genre_order_album_asc ON genre_order
  (genre_id, album_sort, album_id, disc_number, track_number, title_sort, path, id);
--> statement-breakpoint
CREATE INDEX genre_order_album_desc ON genre_order
  (genre_id, album_sort DESC, album_id, disc_number, track_number, title_sort, path, id);
--> statement-breakpoint
CREATE INDEX genre_order_added_asc ON genre_order
  (genre_id, added_at, title_sort, artist_sort, path, id);
--> statement-breakpoint
CREATE INDEX genre_order_added_desc ON genre_order
  (genre_id, added_at DESC, title_sort, artist_sort, path, id);
--> statement-breakpoint
CREATE TRIGGER genre_order_revised_insert AFTER INSERT ON genre_order
BEGIN
  INSERT INTO genre_order_revisions VALUES (NEW.genre_id, 1)
    ON CONFLICT (genre_id) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER genre_order_revised_update AFTER UPDATE ON genre_order
BEGIN
  INSERT INTO genre_order_revisions VALUES (NEW.genre_id, 1)
    ON CONFLICT (genre_id) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER genre_order_revised_delete AFTER DELETE ON genre_order
BEGIN
  INSERT INTO genre_order_revisions VALUES (OLD.genre_id, 1)
    ON CONFLICT (genre_id) DO UPDATE SET revision = revision + 1;
END;
--> statement-breakpoint
CREATE TRIGGER genre_order_track_insert AFTER INSERT ON tracks WHEN NEW.genre_id IS NOT NULL
BEGIN
  INSERT INTO genre_order SELECT * FROM genre_filings WHERE id = NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER genre_order_track_update
AFTER UPDATE OF genre_id, genres, title_sort, artist_id, album_id, disc_number, track_number,
  added_at, path
ON tracks
WHEN OLD.genre_id IS NOT NEW.genre_id OR OLD.genres IS NOT NEW.genres
  OR OLD.title_sort IS NOT NEW.title_sort
  OR OLD.artist_id IS NOT NEW.artist_id OR OLD.album_id IS NOT NEW.album_id
  OR OLD.disc_number IS NOT NEW.disc_number OR OLD.track_number IS NOT NEW.track_number
  OR OLD.added_at IS NOT NEW.added_at OR OLD.path IS NOT NEW.path
BEGIN
  DELETE FROM genre_order WHERE id = OLD.id;
  INSERT INTO genre_order SELECT * FROM genre_filings WHERE id = NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER genre_order_track_delete AFTER DELETE ON tracks
BEGIN
  DELETE FROM genre_order WHERE id = OLD.id;
END;
--> statement-breakpoint
CREATE TRIGGER genre_order_artist_sort AFTER UPDATE OF sort ON artists
WHEN OLD.sort IS NOT NEW.sort
BEGIN
  UPDATE genre_order SET artist_sort = NEW.sort
    WHERE id IN (SELECT id FROM tracks WHERE artist_id = NEW.id);
END;
--> statement-breakpoint
CREATE TRIGGER genre_order_album_sort AFTER UPDATE OF title_sort ON albums
WHEN OLD.title_sort IS NOT NEW.title_sort
BEGIN
  UPDATE genre_order SET album_sort = NEW.title_sort
    WHERE id IN (SELECT id FROM tracks WHERE album_id = NEW.id);
END;
--> statement-breakpoint
CREATE TRIGGER genre_order_decision_insert AFTER INSERT ON track_genre_decisions
WHEN NEW.genre_key IS NOT NULL
BEGIN
  INSERT INTO genre_order SELECT * FROM genre_filings WHERE id = NEW.track_id
    AND genre_id IS NOT (SELECT genre_id FROM tracks WHERE id = NEW.track_id);
END;
--> statement-breakpoint
CREATE TRIGGER genre_order_decision_update
AFTER UPDATE OF own, genre_key ON track_genre_decisions
WHEN OLD.own IS NOT NEW.own OR OLD.genre_key IS NOT NEW.genre_key
BEGIN
  DELETE FROM genre_order WHERE id = NEW.track_id
    AND genre_id IS NOT (SELECT genre_id FROM tracks WHERE id = NEW.track_id);
  INSERT INTO genre_order SELECT * FROM genre_filings WHERE id = NEW.track_id
    AND genre_id IS NOT (SELECT genre_id FROM tracks WHERE id = NEW.track_id);
END;
--> statement-breakpoint
CREATE TRIGGER genre_order_decision_delete AFTER DELETE ON track_genre_decisions
WHEN OLD.genre_key IS NOT NULL
BEGIN
  DELETE FROM genre_order WHERE id = OLD.track_id
    AND genre_id IS NOT (SELECT genre_id FROM tracks WHERE id = OLD.track_id);
END;
--> statement-breakpoint
CREATE TRIGGER genre_order_own_name AFTER UPDATE OF name ON genres
WHEN OLD.name IS NOT NEW.name
BEGIN
  DELETE FROM genre_order WHERE genre_id IS NOT NEW.id
    AND id IN (SELECT id FROM tracks WHERE genre_id = NEW.id);
  INSERT INTO genre_order SELECT * FROM genre_filings WHERE genre_id IS NOT NEW.id
    AND id IN (SELECT id FROM tracks WHERE genre_id = NEW.id);
END;`;

/**
 * #2854: how many songs each two genres have in common, which a genre family counts once. It
 * follows `genre_order` row by row, whatever files a song there, so the list's work grows with the
 * genres and not the songs. A song's other rows are found by the order's primary key.
 */
const m0111 = `CREATE TABLE genre_pairs (
  genre_id integer NOT NULL,
  other_id integer NOT NULL,
  track_count integer NOT NULL,
  PRIMARY KEY (genre_id, other_id)
) WITHOUT ROWID;
--> statement-breakpoint
INSERT INTO genre_pairs
  SELECT a.genre_id, b.genre_id, count(*)
  FROM genre_order a JOIN genre_order b ON b.id = a.id AND b.genre_id > a.genre_id
  GROUP BY a.genre_id, b.genre_id;
--> statement-breakpoint
CREATE TRIGGER genre_pairs_insert AFTER INSERT ON genre_order
BEGIN
  INSERT INTO genre_pairs
    SELECT min(genre_id, NEW.genre_id), max(genre_id, NEW.genre_id), 1 FROM genre_order
    WHERE id = NEW.id AND genre_id != NEW.genre_id
    ON CONFLICT (genre_id, other_id) DO UPDATE SET track_count = track_count + 1;
END;
--> statement-breakpoint
CREATE TRIGGER genre_pairs_delete AFTER DELETE ON genre_order
BEGIN
  UPDATE genre_pairs SET track_count = track_count - 1
    WHERE (genre_id, other_id) IN (
      SELECT min(genre_id, OLD.genre_id), max(genre_id, OLD.genre_id) FROM genre_order
      WHERE id = OLD.id);
END;`;

/** Core splits credits by a new rule (a list of artists is never one): the next scan re-files them. */
const m0112 = `UPDATE credit_revision SET verified = NULL;`;

// What Fix Songs last looked up of each file, this phone only (`schema.ts`'s `fixAttempts`).
const m0113 = `CREATE TABLE fix_attempts (
  track_id integer NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  problem text NOT NULL,
  looked_up_at integer NOT NULL,
  rules integer NOT NULL,
  auto_filled_at integer,
  failed_at integer,
  PRIMARY KEY (track_id, problem)
);`;

// The genres Wave replaced on its own, this phone only (`schema.ts`'s `genreChanges`).
const m0114 = `CREATE TABLE genre_changes (
  track_id integer PRIMARY KEY NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  state text NOT NULL,
  before text,
  after text,
  changed_at integer NOT NULL
);`;

/** A migration's step, run in its transaction. */
type Step = (db: LibraryDatabase) => void;

/**
 * The steps a migration runs, by its tag: `before` its statements (to read what they drop) and
 * `after` them (to fill what they create).
 */
const steps: Readonly<Record<string, { readonly before?: Step; readonly after?: Step }>> = {
  "0084_stream_history": { before: recoverStreams },
  "0085_left_credits": { after: recoverLeftCredits },
  "0086_songs": { after: buildSongs },
  "0087_playlist_item_songs": { after: linkPlaylistItemSongs },
  "0088_song_stars": { after: buildSongStars },
  "0101_merged_duplicate_songs": { after: (db) => void repairMergedDuplicates(db) },
  "0110_brazilian_funk_apart": { after: fileBrazilianFunk },
};

export default {
  steps,
  journal: {
    entries: [
      { idx: 0, when: 1_791_806_400_000, tag: "0000_library", breakpoints: true },
      { idx: 1, when: 1_791_892_800_000, tag: "0001_default_scan_root", breakpoints: true },
      { idx: 2, when: 1_791_979_200_000, tag: "0002_playback_state", breakpoints: true },
      { idx: 3, when: 1_792_065_600_000, tag: "0003_recent_searches", breakpoints: true },
      { idx: 4, when: 1_792_152_000_000, tag: "0004_playlists_favorites", breakpoints: true },
      { idx: 5, when: 1_792_238_400_000, tag: "0005_play_events", breakpoints: true },
      { idx: 6, when: 1_792_324_800_000, tag: "0006_play_source", breakpoints: true },
      { idx: 7, when: 1_792_411_200_000, tag: "0007_recount_plays", breakpoints: true },
      { idx: 8, when: 1_792_497_600_000, tag: "0008_artist_images", breakpoints: true },
      { idx: 9, when: 1_792_584_000_000, tag: "0009_artist_photos", breakpoints: true },
      { idx: 10, when: 1_792_670_400_000, tag: "0010_play_credits", breakpoints: true },
      { idx: 11, when: 1_792_756_800_000, tag: "0011_track_lyrics", breakpoints: true },
      { idx: 12, when: 1_792_843_200_000, tag: "0012_artist_credits", breakpoints: true },
      { idx: 13, when: 1_792_929_600_000, tag: "0013_deleted_track_artists", breakpoints: true },
      { idx: 14, when: 1_793_016_000_000, tag: "0014_yt_artists", breakpoints: true },
      { idx: 15, when: 1_793_102_400_000, tag: "0015_tag_credits", breakpoints: true },
      { idx: 16, when: 1_793_188_800_000, tag: "0016_playlist_yt_entries", breakpoints: true },
      { idx: 17, when: 1_793_275_200_000, tag: "0017_imported_plays", breakpoints: true },
      { idx: 18, when: 1_793_361_600_000, tag: "0018_sync_identity", breakpoints: true },
      { idx: 19, when: 1_793_448_000_000, tag: "0019_sync_state", breakpoints: true },
      { idx: 20, when: 1_793_534_400_000, tag: "0020_sync_removals", breakpoints: true },
      { idx: 21, when: 1_793_620_800_000, tag: "0021_playlist_images", breakpoints: true },
      { idx: 22, when: 1_793_707_200_000, tag: "0022_playlist_revisions", breakpoints: true },
      { idx: 23, when: 1_793_793_600_000, tag: "0023_play_totals", breakpoints: true },
      { idx: 24, when: 1_793_880_000_000, tag: "0024_play_contexts", breakpoints: true },
      { idx: 25, when: 1_793_966_400_000, tag: "0025_unsearched_titles", breakpoints: true },
      { idx: 26, when: 1_794_052_800_000, tag: "0026_explicit", breakpoints: true },
      { idx: 27, when: 1_794_139_200_000, tag: "0027_pending_favorites", breakpoints: true },
      { idx: 28, when: 1_794_225_600_000, tag: "0028_saved_lyrics", breakpoints: true },
      { idx: 29, when: 1_794_312_000_000, tag: "0029_no_better_copies", breakpoints: true },
      { idx: 30, when: 1_794_398_400_000, tag: "0030_lyrics_misses", breakpoints: true },
      { idx: 31, when: 1_794_484_800_000, tag: "0031_streamed_songs", breakpoints: true },
      { idx: 32, when: 1_794_571_200_000, tag: "0032_genre_tags", breakpoints: true },
      { idx: 33, when: 1_794_657_600_000, tag: "0033_file_deletions", breakpoints: true },
      {
        idx: 34,
        when: 1_794_744_000_000,
        tag: "0034_playlist_image_originals",
        breakpoints: true,
      },
      { idx: 35, when: 1_794_830_400_000, tag: "0035_candidate_catalog", breakpoints: true },
      {
        idx: 36,
        when: 1_794_916_800_000,
        tag: "0036_playlist_recommendation_feedback",
        breakpoints: true,
      },
      { idx: 37, when: 1_795_003_200_000, tag: "0037_recording_titles", breakpoints: true },
      { idx: 38, when: 1_795_089_600_000, tag: "0038_genre_order", breakpoints: true },
      { idx: 39, when: 1_795_176_000_000, tag: "0039_listening_history", breakpoints: true },
      { idx: 40, when: 1_795_262_400_000, tag: "0040_streamed_plays", breakpoints: true },
      { idx: 41, when: 1_795_348_800_000, tag: "0041_synced_play_snapshots", breakpoints: true },
      { idx: 42, when: 1_795_435_200_000, tag: "0042_streamed_counts", breakpoints: true },
      { idx: 43, when: 1_795_521_600_000, tag: "0043_queue_persistence", breakpoints: true },
      { idx: 44, when: 1_795_608_000_000, tag: "0044_ongoing_plays", breakpoints: true },
      { idx: 45, when: 1_795_694_400_000, tag: "0045_follows", breakpoints: true },
      { idx: 46, when: 1_795_780_800_000, tag: "0046_follow_releases", breakpoints: true },
      { idx: 47, when: 1_795_867_200_000, tag: "0047_follow_shows", breakpoints: true },
      { idx: 48, when: 1_795_953_600_000, tag: "0048_follow_sync", breakpoints: true },
      { idx: 49, when: 1_796_040_000_000, tag: "0049_streamed_genres", breakpoints: true },
      { idx: 50, when: 1_796_126_400_000, tag: "0050_playlist_video_ids", breakpoints: true },
      { idx: 51, when: 1_796_212_800_000, tag: "0051_skipped_files", breakpoints: true },
      { idx: 52, when: 1_796_299_200_000, tag: "0052_release_date", breakpoints: true },
      { idx: 53, when: 1_796_385_600_000, tag: "0053_playlist_graveyard", breakpoints: true },
      { idx: 54, when: 1_796_472_000_000, tag: "0054_research_not_found", breakpoints: true },
      {
        idx: 55,
        when: 1_796_558_400_000,
        tag: "0055_dismissed_follow_suggestions",
        breakpoints: true,
      },
      {
        idx: 56,
        when: 1_796_644_800_000,
        tag: "0056_playlist_entries_outlive_songs",
        breakpoints: true,
      },
      { idx: 57, when: 1_796_731_200_000, tag: "0057_loudness_tags", breakpoints: true },
      { idx: 58, when: 1_796_817_600_000, tag: "0058_loudness_measurements", breakpoints: true },
      { idx: 59, when: 1_796_904_000_000, tag: "0059_list_download_members", breakpoints: true },
      { idx: 60, when: 1_796_990_400_000, tag: "0060_lyrics_search_index", breakpoints: true },
      {
        idx: 61,
        when: 1_797_076_800_000,
        tag: "0061_saved_lyrics_search_index",
        breakpoints: true,
      },
      { idx: 62, when: 1_797_163_200_000, tag: "0062_dislikes", breakpoints: true },
      { idx: 63, when: 1_797_249_600_000, tag: "0063_dislike_sync", breakpoints: true },
      { idx: 64, when: 1_797_336_000_000, tag: "0064_pull_dislikes", breakpoints: true },
      { idx: 65, when: 1_797_422_400_000, tag: "0065_dj_mood_features", breakpoints: true },
      { idx: 66, when: 1_797_508_800_000, tag: "0066_dj_library_mood_features", breakpoints: true },
      {
        idx: 67,
        when: 1_797_595_200_000,
        tag: "0067_playlist_entry_restores",
        breakpoints: true,
      },
      {
        idx: 68,
        when: 1_797_681_600_000,
        tag: "0068_collaborative_playlists",
        breakpoints: true,
      },
      { idx: 69, when: 1_797_768_000_000, tag: "0069_kept_play_totals", breakpoints: true },
      { idx: 70, when: 1_797_854_400_000, tag: "0070_dj_mood_failures", breakpoints: true },
      { idx: 71, when: 1_797_940_800_000, tag: "0071_quiet_kept_triggers", breakpoints: true },
      { idx: 72, when: 1_798_027_200_000, tag: "0072_artist_follow_keys", breakpoints: true },
      { idx: 73, when: 1_798_113_600_000, tag: "0073_playlist_match_titles", breakpoints: true },
      { idx: 74, when: 1_798_200_000_000, tag: "0074_look_changes", breakpoints: true },
      { idx: 75, when: 1_798_286_400_000, tag: "0075_favorites_without_file", breakpoints: true },
      { idx: 76, when: 1_798_372_800_000, tag: "0076_video_album_lookup", breakpoints: true },
      { idx: 77, when: 1_798_459_200_000, tag: "0077_received_invites", breakpoints: true },
      { idx: 78, when: 1_798_545_600_000, tag: "0078_genre_classifications", breakpoints: true },
      {
        idx: 79,
        when: 1_798_632_000_000,
        tag: "0079_recent_plays_and_credit_revision",
        breakpoints: true,
      },
      { idx: 80, when: 1_798_718_400_000, tag: "0080_sound_profiles", breakpoints: true },
      { idx: 81, when: 1_798_804_800_000, tag: "0081_stream_evidence", breakpoints: true },
      { idx: 82, when: 1_798_891_200_000, tag: "0082_sound_streams", breakpoints: true },
      { idx: 83, when: 1_798_977_600_000, tag: "0083_release_answers", breakpoints: true },
      { idx: 84, when: 1_799_064_000_000, tag: "0084_stream_history", breakpoints: true },
      { idx: 85, when: 1_799_150_400_000, tag: "0085_left_credits", breakpoints: true },
      { idx: 86, when: 1_799_236_800_000, tag: "0086_songs", breakpoints: true },
      { idx: 87, when: 1_799_323_200_000, tag: "0087_playlist_item_songs", breakpoints: true },
      { idx: 88, when: 1_799_409_600_000, tag: "0088_song_stars", breakpoints: true },
      { idx: 89, when: 1_799_496_000_000, tag: "0089_lyrics_index_times", breakpoints: true },
      { idx: 90, when: 1_799_582_400_000, tag: "0090_release_deezer_ids", breakpoints: true },
      { idx: 91, when: 1_799_668_800_000, tag: "0091_retire_quality_switch", breakpoints: true },
      { idx: 92, when: 1_799_755_200_000, tag: "0092_video_type", breakpoints: true },
      { idx: 93, when: 1_799_841_600_000, tag: "0093_video_originals", breakpoints: true },
      { idx: 94, when: 1_799_928_000_000, tag: "0094_beat_edges", breakpoints: true },
      { idx: 95, when: 1_800_014_400_000, tag: "0095_recognized_songs", breakpoints: true },
      { idx: 96, when: 1_800_100_800_000, tag: "0096_held_playlist_deletes", breakpoints: true },
      { idx: 97, when: 1_800_187_200_000, tag: "0097_deleted_genre_copies", breakpoints: true },
      { idx: 98, when: 1_800_273_600_000, tag: "0098_play_removals", breakpoints: true },
      { idx: 99, when: 1_800_360_000_000, tag: "0099_opened_results", breakpoints: true },
      { idx: 100, when: 1_800_446_400_000, tag: "0100_queue_songs", breakpoints: true },
      {
        idx: 101,
        when: 1_800_532_800_000,
        tag: "0101_merged_duplicate_songs",
        breakpoints: true,
      },
      { idx: 102, when: 1_800_619_200_000, tag: "0102_sent_with_song", breakpoints: true },
      { idx: 103, when: 1_800_705_600_000, tag: "0103_release_videos", breakpoints: true },
      { idx: 104, when: 1_800_792_000_000, tag: "0104_release_failures", breakpoints: true },
      { idx: 105, when: 1_800_878_400_000, tag: "0105_song_list_revision", breakpoints: true },
      { idx: 106, when: 1_800_964_800_000, tag: "0106_removed_playlist_images", breakpoints: true },
      { idx: 107, when: 1_801_051_200_000, tag: "0107_genre_artist_answers", breakpoints: true },
      { idx: 108, when: 1_801_137_600_000, tag: "0108_track_genre_decisions", breakpoints: true },
      { idx: 109, when: 1_801_224_000_000, tag: "0109_probable_genre_order", breakpoints: true },
      { idx: 110, when: 1_801_310_400_000, tag: "0110_brazilian_funk_apart", breakpoints: true },
      { idx: 111, when: 1_801_396_800_000, tag: "0111_genre_pairs", breakpoints: true },
      { idx: 112, when: 1_801_483_200_000, tag: "0112_split_artist_lists", breakpoints: true },
      { idx: 113, when: 1_801_569_600_000, tag: "0113_fix_attempts", breakpoints: true },
      { idx: 114, when: 1_801_656_000_000, tag: "0114_genre_changes", breakpoints: true },
      { idx: 115, when: 1_801_742_400_000, tag: "0115_playlist_timeline", breakpoints: true },
      { idx: 116, when: 1_801_828_800_000, tag: "0116_timeline_sync", breakpoints: true },
      { idx: 117, when: 1_801_915_200_000, tag: "0117_timeline_hidden_state", breakpoints: true },
      { idx: 118, when: 1_802_001_600_000, tag: "0118_timeline_hidden_push", breakpoints: true },
      { idx: 119, when: 1_802_088_000_000, tag: "0119_timeline_cursor", breakpoints: true },
      { idx: 120, when: 1_802_174_400_000, tag: "0120_legacy_removal_songs", breakpoints: true },
      { idx: 121, when: 1_802_260_800_000, tag: "0121_artwork_refs", breakpoints: true },
      { idx: 122, when: 1_802_347_200_000, tag: "0122_library_cleanup", breakpoints: true },
      {
        idx: 123,
        when: 1_802_433_600_000,
        tag: "0123_home_follow_revision",
        breakpoints: true,
      },
    ],
  },
  migrations: {
    m0000,
    m0001,
    m0002,
    m0003,
    m0004,
    m0005,
    m0006,
    m0007,
    m0008,
    m0009,
    m0010,
    m0011,
    m0012,
    m0013,
    m0014,
    m0015,
    m0016: mPlaylistYtEntries,
    m0017: mImportedPlays,
    m0018: mSyncIdentity,
    m0019: mSyncState,
    m0020: mSyncRemovals,
    m0021: mPlaylistImages,
    m0022: mPlaylistRevisions,
    m0023: mPlayTotals,
    m0024: mPlayContexts,
    m0025: mUnsearchedTitles,
    m0026: mExplicit,
    m0027: mPendingFavorites,
    m0028: mSavedLyrics,
    m0029: mNoBetterCopies,
    m0030: mLyricsMisses,
    m0031: mStreamedSongs,
    m0032: mGenreTags,
    m0033: mFileDeletions,
    m0034: mPlaylistImageOriginals,
    m0035: mCandidateCatalog,
    m0036: mPlaylistRecommendationFeedback,
    m0037: mRecordingTitles,
    m0038: mGenreOrder,
    m0039: mListeningHistory,
    m0040: mStreamedPlays,
    m0041: mSyncedPlaySnapshots,
    m0042: mStreamedCounts,
    m0043: mQueuePersistence,
    m0044: mOngoingPlays,
    m0045,
    m0046,
    m0047,
    m0048,
    m0049,
    m0050,
    m0051,
    m0052,
    m0053,
    m0054,
    m0055,
    m0056,
    m0057,
    m0058,
    m0059,
    m0060,
    m0061,
    m0062,
    m0063,
    m0064,
    m0065,
    m0066,
    m0067,
    m0068,
    m0069: mKeptPlayTotals,
    m0070,
    m0071: mQuietKeptTriggers,
    m0072,
    m0073,
    m0074,
    m0075,
    m0076,
    m0077,
    m0078,
    m0079,
    m0080,
    m0081,
    m0082,
    m0083,
    m0084,
    m0085,
    m0086: mSongs,
    m0087: mPlaylistItemSongs,
    m0088: mSongStars,
    m0089,
    m0090,
    m0091,
    m0092,
    m0093,
    m0094,
    m0095,
    m0096,
    m0097,
    m0098: mPlayRemovals,
    m0099,
    m0100,
    m0101,
    m0102,
    m0103,
    m0104,
    m0105: mSongListRevision,
    m0106,
    m0107,
    m0108,
    m0109,
    m0110: brazilianFunkSql,
    m0111,
    m0112,
    m0113,
    m0114,
    m0115,
    m0116,
    m0117,
    m0118,
    m0119,
    m0120,
    m0121,
    m0122: mLibraryCleanup,
    m0123: mHomeFollowRevision,
  },
};
