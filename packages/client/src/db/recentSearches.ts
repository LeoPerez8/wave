/**
 * Search's recent searches (docs/spec.md, story 50): the texts searched and the results opened, one
 * list over two tables. On this phone only, never synced. Core's `rememberRecent` decides what is
 * kept; a write touches only the rows that change, so the others keep their times.
 */
import {
  readOpenedResult,
  RECENT_SEARCHES,
  rememberRecent,
  restoreRecent,
  type OpenedResult,
  type RecentEntry,
} from "@wave/core";
import { and, asc, eq, sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { albumArtists, albums, artists, openedResults, recentSearches, tracks } from "./schema.ts";

/** A row of the recent searches as it is stored: a text goes by its words, an opened result by [id]. */
export type RecentSearch =
  | Extract<RecentEntry, { readonly kind: "text" }>
  | (Extract<RecentEntry, { readonly kind: "opened" }> & { readonly id: number });

/** Every row stored, newest first, in one read; one this Wave can't read is left out, and left there. */
const storedRows = (db: Pick<LibraryDatabase, "all">): RecentSearch[] =>
  db
    .all<{ id: number | null; value: string; at: number }>(
      sql`SELECT NULL AS "id", query AS "value", searched_at AS "at" FROM recent_searches
        UNION ALL SELECT id, result, opened_at FROM opened_results
        ORDER BY "at" DESC, "id" DESC`,
    )
    .flatMap(({ id, value, at }): RecentSearch[] => {
      if (id === null) return [{ kind: "text", query: value, at }];
      const result = readOpenedResult(value);
      return result === null ? [] : [{ kind: "opened", id, result, at }];
    });

/** The recent searches, newest first. */
export const listRecentSearches = (db: Pick<LibraryDatabase, "all">): readonly RecentSearch[] =>
  storedRows(db).slice(0, RECENT_SEARCHES);

/** The texts among [recent], for a device that keeps no opened results (the desktop). */
export const recentTexts = (recent: readonly RecentSearch[]): readonly string[] =>
  recent.flatMap((entry) => (entry.kind === "text" ? [entry.query] : []));

const insertRow = (tx: LibraryDatabase, entry: RecentEntry & { readonly id?: number }): void => {
  if (entry.kind === "text")
    tx.insert(recentSearches).values({ query: entry.query, searchedAt: entry.at }).run();
  else
    tx.insert(openedResults)
      .values({ id: entry.id, result: JSON.stringify(entry.result), openedAt: entry.at })
      .run();
};

const deleteRow = (tx: LibraryDatabase, entry: RecentSearch): void => {
  if (entry.kind === "text")
    tx.delete(recentSearches).where(eq(recentSearches.query, entry.query)).run();
  else tx.delete(openedResults).where(eq(openedResults.id, entry.id)).run();
};

/** Takes one row off the list; the others stay as they are. Gives the list, newest first. */
export const removeRecentSearch = (
  db: LibraryDatabase,
  entry: RecentSearch,
): readonly RecentSearch[] => {
  deleteRow(db, entry);
  return listRecentSearches(db);
};

/** Turns the stored rows [before] into [next]: what left goes, what is new comes in. */
const replaceRows = (
  tx: LibraryDatabase,
  before: readonly RecentSearch[],
  next: readonly (RecentSearch | RecentEntry)[],
): void => {
  const kept = new Set<RecentEntry>(next);
  const stored = new Set<RecentEntry>(before);
  for (const entry of before) if (!kept.has(entry)) deleteRow(tx, entry);
  for (const entry of next) if (!stored.has(entry)) insertRow(tx, entry);
};

const remember = (db: LibraryDatabase, entry: RecentEntry): readonly RecentSearch[] =>
  db.transaction((tx) => {
    const before = storedRows(tx);
    const next = rememberRecent(before, entry);
    if (next !== before) replaceRows(tx, before, next);
    return listRecentSearches(tx);
  });

/** Keeps [query] as text; gives the list, newest first. */
export const rememberSearch = (
  db: LibraryDatabase,
  query: string,
  now: number,
): readonly RecentSearch[] => remember(db, { kind: "text", query, at: now });

/**
 * [result] with what the Library knows of it beyond its row: each artist an album credits, and the
 * video a song was downloaded from. Both are what finds it again once it has left. A result opened
 * again from this list may be older than its song's row, whose file can be another song's by now,
 * so its title has to agree.
 */
const withLibraryFacts = (db: LibraryDatabase, result: OpenedResult): OpenedResult => {
  if (result.kind === "album" && result.libraryId !== null) {
    const names = db
      .select({ name: artists.name })
      .from(albumArtists)
      .innerJoin(artists, eq(artists.id, albumArtists.artistId))
      .innerJoin(albums, eq(albums.id, albumArtists.albumId))
      .where(and(eq(albums.id, result.libraryId), eq(albums.title, result.title)))
      .orderBy(asc(albumArtists.position))
      .all()
      .map(({ name }) => name);
    return names.length === 0 ? result : { ...result, artists: names };
  }
  if (result.kind === "song" && result.source === "library" && result.videoId === null) {
    const row = db
      .select({ videoId: tracks.videoId })
      .from(tracks)
      .where(and(eq(tracks.id, result.libraryId), eq(tracks.title, result.title)))
      .get();
    return { ...result, videoId: row?.videoId || null };
  }
  return result;
};

/** Keeps an artist, album or song opened from the results; gives the list, newest first. */
export const rememberOpened = (
  db: LibraryDatabase,
  result: OpenedResult,
  now: number,
): readonly RecentSearch[] =>
  remember(db, { kind: "opened", result: withLibraryFacts(db, result), at: now });

/** Clears the recent searches, and gives them for Undo (`restoreRecentSearches`). */
export const clearRecentSearches = (db: LibraryDatabase): readonly RecentSearch[] =>
  db.transaction((tx) => {
    const cleared = listRecentSearches(tx);
    tx.delete(recentSearches).run();
    tx.delete(openedResults).run();
    return cleared;
  });

/**
 * Undo of a clear: the rows [cleared] come back with their times, after any made since (Core's
 * `restoreRecent`). Returns the list, newest first.
 */
export const restoreRecentSearches = (
  db: LibraryDatabase,
  cleared: readonly RecentSearch[],
): readonly RecentSearch[] =>
  db.transaction((tx) => {
    const since = storedRows(tx);
    replaceRows(tx, since, restoreRecent(since, cleared));
    return listRecentSearches(tx);
  });
