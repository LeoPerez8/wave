/**
 * Whether a sync has to go over the song list (`syncCycle.ts`' `settleSteps`): giving the account's
 * songs to files here, planning what goes up and bringing the missing songs in line read every
 * song of the phone and of the account, and find nothing unless one of them changed (#2734).
 * Triggers raise a revision on every write those three read (`mSongListRevision`), whoever makes
 * it: a scan, a retag, a pulled song, a song linked to a file. A sync that finished the three keeps
 * the revision they began at, so what they or anything else wrote meanwhile is looked at again.
 * Kept free of Expo for the store tests.
 */
import { eq } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";

/** Raises the revision: the body of each trigger. */
const RAISE = "BEGIN UPDATE song_list_state SET revision = revision + 1; END;";

/** The [columns] an update changed, each an expression over its row (`$`: `old` or `new`). */
const changed = (columns: readonly string[]): string => {
  const of = (row: string) => columns.map((column) => column.replaceAll("$", row)).join(", ");
  return `(${of("old")}) IS NOT (${of("new")})`;
};

/** Whether the song of the alias [row] is a file's: only those are looked up by their aliases. */
const filed = (row: string) => `EXISTS (SELECT 1 FROM song_files WHERE song_id = ${row}.song_id)`;

/**
 * Migration `0105_song_list_revision`'s statements: the revision, its triggers, and the index a
 * sync finds the plays with no song on this phone by.
 */
export const mSongListRevision = [
  `CREATE TABLE song_list_state (
	id integer PRIMARY KEY NOT NULL,
	revision integer DEFAULT 0 NOT NULL,
	settled text
);`,
  `INSERT INTO song_list_state (id) VALUES (1);`,
  `CREATE TRIGGER song_list_track_insert AFTER INSERT ON tracks ${RAISE}`,
  `CREATE TRIGGER song_list_track_delete AFTER DELETE ON tracks ${RAISE}`,
  `CREATE TRIGGER song_list_track_change AFTER UPDATE OF recording_key, path, size_bytes, title,
  artist_credit, album_id, genre_id, disc_number, track_number, duration_ms, release_date, year,
  video_id, added_at ON tracks
WHEN ${changed([
    "$.recording_key",
    "$.path IS NULL",
    "$.size_bytes = 0",
    "$.title",
    "$.artist_credit",
    "$.album_id",
    "$.genre_id",
    "$.disc_number",
    "$.track_number",
    "$.duration_ms",
    "$.release_date",
    "$.year",
    "$.video_id",
    "$.added_at",
  ])} ${RAISE}`,
  `CREATE TRIGGER song_list_album_change AFTER UPDATE OF title, album_artist_credit ON albums
WHEN ${changed(["$.title", "$.album_artist_credit"])} ${RAISE}`,
  `CREATE TRIGGER song_list_genre_change AFTER UPDATE OF name ON genres
WHEN old.name IS NOT new.name ${RAISE}`,
  `CREATE TRIGGER song_list_account_insert AFTER INSERT ON account_songs ${RAISE}`,
  `CREATE TRIGGER song_list_account_delete AFTER DELETE ON account_songs ${RAISE}`,
  `CREATE TRIGGER song_list_account_change AFTER UPDATE ON account_songs
WHEN ${changed(["$.recording_key", "$.song", "$.changed_at", "$.phone_id", "$.deleted", "$.local"])} ${RAISE}`,
  `CREATE TRIGGER song_list_file_insert AFTER INSERT ON song_files ${RAISE}`,
  `CREATE TRIGGER song_list_file_delete AFTER DELETE ON song_files ${RAISE}`,
  `CREATE TRIGGER song_list_file_change AFTER UPDATE ON song_files
WHEN ${changed(["$.track_id", "$.song_id"])} ${RAISE}`,
  `CREATE TRIGGER song_list_alias_insert AFTER INSERT ON song_aliases WHEN ${filed("new")} ${RAISE}`,
  `CREATE TRIGGER song_list_alias_delete AFTER DELETE ON song_aliases WHEN ${filed("old")} ${RAISE}`,
  `CREATE TRIGGER song_list_alias_change AFTER UPDATE ON song_aliases
WHEN ${changed(["$.alias", "$.song_id"])} AND (${filed("old")} OR ${filed("new")}) ${RAISE}`,
  `CREATE INDEX play_events_detached_idx ON play_events (track_id, video_id)
  WHERE track_id IS NULL AND video_id IS NULL;`,
].join("\n--> statement-breakpoint\n");

const { songListState } = schema;

const read = (db: LibraryDatabase) =>
  db.select().from(songListState).where(eq(songListState.id, 1)).get();

/** The song list as it stands under the rules of the Wave version [release]. */
const markOf = (revision: number, release: string): string => `${revision}@${release}`;

/**
 * The mark to keep once a sync went over the song list as it now stands, or null when it needn't:
 * nothing it reads changed since one finished under the same Wave version [release] (another
 * may decide otherwise). When no one [asked], only a song list still owed a sync is gone over.
 */
export const songListDue = (
  db: LibraryDatabase,
  { asked, release }: { readonly asked: boolean; readonly release: string },
): string | null => {
  const state = read(db);
  const mark = markOf(state?.revision ?? 0, release);
  if (state === undefined) return asked ? mark : null;
  if (state.settled === null) return mark;
  return asked && state.settled !== mark ? mark : null;
};

/** A sync went over the song list as it stood at [mark] (`songListDue`). */
export const settleSongList = (db: LibraryDatabase, mark: string): void => {
  db.update(songListState).set({ settled: mark }).where(eq(songListState.id, 1)).run();
};

/**
 * A sync has to go over the song list, whether anything asks for it or not: the Library joined an
 * account, or a pull brought songs. Run it in the transaction that did, so a sync cut short
 * after it leaves the song list to the next.
 */
export const oweSongList = (tx: LibraryDatabase): void => {
  tx.update(songListState).set({ settled: null }).where(eq(songListState.id, 1)).run();
};
