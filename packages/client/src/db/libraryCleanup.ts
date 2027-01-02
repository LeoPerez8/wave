/**
 * Whether the Library may hold something a clean-up (`pruneOrphans`) would take away or file again
 * (#3460): the clean-up reads every song, album and artist, and finds nothing unless one of them
 * changed. Triggers raise a revision on every write it reads, whoever makes it: a scan, a
 * download, a tag edit, a sync. `credit_revision`'s (migration 0079) already raise on the songs,
 * albums and artists that come and go, their credits and the artists they're filed under; the ones
 * here add the rest. A clean-up keeps the revisions it left in its own transaction, so one that
 * is undone keeps nothing. Kept free of Expo for the store tests.
 */
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";

/** Raises the revision: the body of each trigger. */
const RAISE = "BEGIN UPDATE library_cleanup SET revision = revision + 1; END;";

/** The trigger on an update of [columns] of [table] that changes one. */
const onChange = (table: string, columns: readonly string[]): string => {
  const of = (row: string) => columns.map((column) => `${row}.${column}`).join(", ");
  return `CREATE TRIGGER library_cleanup_${table}_change AFTER UPDATE OF ${columns.join(", ")}
ON ${table} WHEN (${of("old")}) IS NOT (${of("new")}) ${RAISE}`;
};

/** Migration `0122_library_cleanup`'s statements: the revision and its triggers. */
export const mLibraryCleanup = [
  `CREATE TABLE library_cleanup (
	id integer PRIMARY KEY NOT NULL,
	revision integer DEFAULT 0 NOT NULL,
	cleaned text
);`,
  `INSERT INTO library_cleanup (id) VALUES (1);`,
  // What a song is filed under: one it leaves may have no other.
  onChange("tracks", ["album_id", "folder_id", "genre_id", "artist_id"]),
  // What an artist's image is picked from (`refreshArtistImages`), and the image.
  onChange("albums", ["album_artist_id", "year", "title_sort", "artwork_hash"]),
  onChange("artists", ["artwork_hash"]),
  // A folder or genre no song may be filed under.
  `CREATE TRIGGER library_cleanup_folder_insert AFTER INSERT ON folders ${RAISE}`,
  `CREATE TRIGGER library_cleanup_genre_insert AFTER INSERT ON genres ${RAISE}`,
  onChange("genres", ["key"]),
  // What else keeps a genre (`dropUnusedGenres`): a decision, and a song it lists.
  `CREATE TRIGGER library_cleanup_decision_delete AFTER DELETE ON track_genre_decisions
WHEN old.genre_key IS NOT NULL ${RAISE}`,
  onChange("track_genre_decisions", ["genre_key"]),
  // A song's row is written again whenever its title or place changes: only a genre's last counts.
  `CREATE TRIGGER library_cleanup_listing_delete AFTER DELETE ON genre_order
WHEN NOT EXISTS (SELECT 1 FROM genre_order WHERE genre_id = old.genre_id) ${RAISE}`,
].join("\n--> statement-breakpoint\n");

/** The Library's revisions as they stand, under the rules of the Wave version [release]. */
const markOf = (release: string) => sql`(SELECT l.revision || ':' || c.revision || '@' || ${release}
  FROM library_cleanup AS l, credit_revision AS c)`;

/**
 * Whether the Library is as its last clean-up left it, under the same Wave version [release]
 * (another may pick images or file songs otherwise). Its credits must be filed as they split too:
 * either the stamp says so, or this process filed them ([filed]).
 */
export const libraryClean = (
  db: LibraryDatabase,
  { release, filed }: { readonly release: string; readonly filed: boolean },
): boolean =>
  db.get<{ clean: number }>(sql`SELECT coalesce(l.cleaned = ${markOf(release)}
      AND c.verified IS NOT NULL AND (${filed ? 1 : 0} OR c.verified = c.revision), 0) AS "clean"
    FROM library_cleanup AS l, credit_revision AS c`)?.clean === 1;

/** The clean-up ended: run it last, in its transaction. */
export const libraryCleaned = (tx: LibraryDatabase, release: string): void => {
  tx.run(sql`UPDATE library_cleanup SET cleaned = ${markOf(release)}`);
};
