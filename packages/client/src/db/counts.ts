/**
 * How many items each Library entry holds, for the counts on the Library tab.
 * Kept free of Expo so the store tests run it against a real SQLite
 * (`testDatabase.ts`).
 */
import type { LibrarySectionSlug } from "@wave/core";
import { sql } from "drizzle-orm";

import { CREDITED_SONGS } from "./artists.ts";
import type { LibraryDatabase } from "./database.ts";

/** One count per Library entry, keyed by its section slug. */
export type LibraryCounts = Readonly<Record<LibrarySectionSlug, number>>;

/**
 * Counts what each Library list shows: every playlist (empty ones too); artists,
 * albums and genres with songs (an artist counts through every song
 * credited to them, as Library › Artists lists them); songs; and favorites,
 * the starred songs (`song_stars`), with a file or without, each once: deleting or
 * downloading a file again never changes it. Tombstones (removed playlists and stars) aren't
 * counted.
 */
export const libraryCounts = (db: LibraryDatabase): LibraryCounts =>
  db.get<LibraryCounts>(sql`
    SELECT
      (SELECT count(*) FROM playlists WHERE NOT deleted) AS "playlists",
      (SELECT count(DISTINCT artist_id) FROM (${CREDITED_SONGS})) AS "artists",
      (SELECT count(DISTINCT album_id) FROM tracks) AS "albums",
      (SELECT count(*) FROM tracks) AS "songs",
      (SELECT count(DISTINCT genre_id) FROM genre_order) AS "genres",
      (SELECT count(*) FROM song_stars WHERE NOT deleted) AS "favorites"`)!;

/** How big the Library is, as a performance run records it (docs/performance/README.md). */
export interface LibraryScale {
  readonly tracks: number;
  /** Playlists the owner sees (not tombstones). */
  readonly playlists: number;
  /** Entries in those playlists, Library songs and YT Music songs alike. */
  readonly playlistItems: number;
  /** Entries in the biggest of them. */
  readonly largestPlaylist: number;
  /** Rows in the play history, imported plays included. */
  readonly playEvents: number;
}

/** The Library's `LibraryScale`, for the perf build's run metadata. */
export const libraryScale = (db: LibraryDatabase): LibraryScale =>
  db.get<LibraryScale>(sql`
    WITH sizes AS (
      SELECT count(playlist_items.id) AS size FROM playlists
      LEFT JOIN playlist_items
        ON playlist_items.playlist_id = playlists.id AND NOT playlist_items.deleted
      WHERE NOT playlists.deleted
      GROUP BY playlists.id)
    SELECT
      (SELECT count(*) FROM tracks) AS "tracks",
      (SELECT count(*) FROM sizes) AS "playlists",
      (SELECT coalesce(sum(size), 0) FROM sizes) AS "playlistItems",
      (SELECT coalesce(max(size), 0) FROM sizes) AS "largestPlaylist",
      (SELECT count(*) FROM play_events) AS "playEvents"`)!;
