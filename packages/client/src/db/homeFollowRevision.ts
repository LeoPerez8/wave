/**
 * What Home's follow cards are read from, as two revisions triggers raise (#3461), so a play's
 * saves read nothing that can't have changed.
 * - `listening`: what `followReleaseListening` answers from: the Library's artists, albums and
 *   songs, and which songs and recordings were heard (have a counted play that wasn't removed).
 * - `follows`: the rest of Home's read (`readHomeFollowSnapshot`): the follows, the releases and
 *   shows kept for them, and the hidden releases.
 *
 * A play raises the first only when it is its song's first counted one, or the last to go: the
 * totals kept per song can't tell, since they are written again at each save of a play.
 * Kept free of Expo for the store tests.
 */
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";

type Revision = "listening" | "follows";

const raise = (revision: Revision) =>
  `BEGIN UPDATE home_follow_state SET ${revision} = ${revision} + 1; END;`;

const trigger = (revision: Revision, name: string, on: string, when?: string): string =>
  `CREATE TRIGGER home_follow_${name} AFTER ${on}${when === undefined ? "" : `\nWHEN ${when}`} ${raise(revision)}`;

/** The triggers on a row of [table] that comes, goes or changes one of [columns]. */
const onRows = (revision: Revision, table: string, columns: readonly string[]): string[] => [
  trigger(revision, `${table}_insert`, `INSERT ON ${table}`),
  trigger(revision, `${table}_delete`, `DELETE ON ${table}`),
  onChange(revision, table, columns),
];

const onChange = (revision: Revision, table: string, columns: readonly string[]): string => {
  const of = (row: string) => columns.map((column) => `${row}.${column}`).join(", ");
  return trigger(
    revision,
    `${table}_change`,
    `UPDATE OF ${columns.join(", ")} ON ${table}`,
    `(${of("old")}) IS NOT (${of("new")})`,
  );
};

/** Whether the song of [row] has a counted play. */
const heard = (row: string) =>
  `EXISTS (SELECT 1 FROM song_totals WHERE song_id = ${row}.song_id AND counted_plays > 0)`;

/** The triggers on a row of [table] that ties [column] to a heard song: an unheard one says nothing. */
const onHeard = (table: string, column: string): string[] => [
  trigger("listening", `${table}_insert`, `INSERT ON ${table}`, heard("new")),
  trigger("listening", `${table}_delete`, `DELETE ON ${table}`, heard("old")),
  trigger(
    "listening",
    `${table}_change`,
    `UPDATE OF ${column}, song_id ON ${table}`,
    `(old.${column}, old.song_id) IS NOT (new.${column}, new.song_id)
  AND (${heard("old")} OR ${heard("new")})`,
  ),
];

const counts = (row: string) => `(${row}.counted AND NOT ${row}.removed)`;

/** Whether the play [row] counts and no other does for its song and recording. */
const onlyPlay = (row: string) => `(${counts(row)} AND NOT EXISTS (SELECT 1 FROM play_events AS p
    WHERE p.song_id = ${row}.song_id AND p.id <> ${row}.id
      AND p.recording_key IS ${row}.recording_key AND ${counts("p")}))`;

/** Migration `0123_home_follow_revision`'s statements: the revisions and their triggers. */
export const mHomeFollowRevision = [
  `CREATE TABLE home_follow_state (
	id integer PRIMARY KEY NOT NULL,
	listening integer DEFAULT 0 NOT NULL,
	follows integer DEFAULT 0 NOT NULL
);`,
  `INSERT INTO home_follow_state (id) VALUES (1);`,
  // An artist comes or goes with an album of theirs, or changes no answer.
  onChange("listening", "artists", ["name", "follow_key"]),
  ...onRows("listening", "albums", ["title", "album_artist_id"]),
  ...onRows("listening", "tracks", ["album_id", "recording_key", "video_id"]),
  ...onHeard("song_aliases", "alias"),
  ...onHeard("song_files", "track_id"),
  trigger("listening", "play_insert", "INSERT ON play_events", onlyPlay("new")),
  trigger("listening", "play_delete", "DELETE ON play_events", onlyPlay("old")),
  trigger(
    "listening",
    "play_change",
    "UPDATE OF counted, removed, song_id, recording_key ON play_events",
    `(${counts("old")}, old.song_id, old.recording_key)
    IS NOT (${counts("new")}, new.song_id, new.recording_key)
  AND (${onlyPlay("old")} OR ${onlyPlay("new")})`,
  ),
  ...onRows("follows", "follows", [
    "name",
    "level",
    "followed_at",
    "deezer_id",
    "yt_browse_id",
    "deleted",
  ]),
  ...onRows("follows", "follow_release_cache", ["releases"]),
  ...onRows("follows", "follow_show_cache", ["country", "shows"]),
  ...onRows("follows", "hidden_follow_releases", ["deleted"]),
].join("\n--> statement-breakpoint\n");

export interface HomeFollowRevision {
  readonly listening: number;
  readonly follows: number;
}

/** Both revisions as they stand. */
export const homeFollowRevision = (db: LibraryDatabase): HomeFollowRevision =>
  db.get<HomeFollowRevision>(
    sql`SELECT listening AS "listening", follows AS "follows" FROM home_follow_state`,
  )!;
