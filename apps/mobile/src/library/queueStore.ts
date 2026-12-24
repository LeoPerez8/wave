import {
  clearRecognizedSongs,
  keepRecognizedSong,
  listRecognizedSongs,
  removeRecognizedSong,
  restoreRecognizedSongs,
  type RecognizedSongRow,
  type RemovedRecognizedSong,
} from "@wave/client/db/recognizedSongs";
import {
  clearRecentSearches,
  listRecentSearches,
  rememberOpened,
  rememberSearch,
  removeRecentSearch,
  restoreRecentSearches,
  type RecentSearch,
} from "@wave/client/db/recentSearches";
import type { OpenedResult, QueueWrite } from "@wave/core";
import * as Effect from "effect/Effect";
import {
  loadPlayback,
  loadQueueSongs,
  savePlayback,
  type QueueSongRow,
  type QueueSongRows,
  type SavedPlayback,
} from "@wave/client/db/playback";
import type { LibraryStoreAccess, LibraryStoreError } from "./libraryStoreAccess.ts";

/** The Library store's saved queue, recent searches and recognized songs. */
export interface QueueStore {
  readonly loadPlayback: Effect.Effect<SavedPlayback | null, LibraryStoreError>;
  /**
   * Saves the parts of the queue a change touched (Core's `queueWrite`), with what changed of
   * its [songs]' details (Core's `queueSongsWrite`), all of it or none.
   */
  readonly saveQueue: (
    write: QueueWrite,
    songs?: QueueSongRows,
  ) => Effect.Effect<void, LibraryStoreError>;
  /** The details saved with the queue of its songs the Library hasn't. */
  readonly savedQueueSongs: Effect.Effect<readonly QueueSongRow[], LibraryStoreError>;
  readonly savePosition: (positionMs: number) => Effect.Effect<void, LibraryStoreError>;
  /** The recent searches, newest first. */
  readonly listRecentSearches: Effect.Effect<readonly RecentSearch[], LibraryStoreError>;
  /** Keeps a text searched (see Core's `rememberRecent`); returns the list, newest first. */
  readonly rememberSearch: (
    query: string,
  ) => Effect.Effect<readonly RecentSearch[], LibraryStoreError>;
  /** Keeps an artist, album or song opened from Search; returns the list, newest first. */
  readonly rememberOpened: (
    result: OpenedResult,
  ) => Effect.Effect<readonly RecentSearch[], LibraryStoreError>;
  /** Takes one row off the recent searches; returns the list, newest first. */
  readonly removeRecentSearch: (
    entry: RecentSearch,
  ) => Effect.Effect<readonly RecentSearch[], LibraryStoreError>;
  /** Clears the recent searches; returns them for `restoreRecentSearches`. */
  readonly clearRecentSearches: Effect.Effect<readonly RecentSearch[], LibraryStoreError>;
  /** Undo of a clear; returns the recent searches after it, newest first. */
  readonly restoreRecentSearches: (
    cleared: readonly RecentSearch[],
  ) => Effect.Effect<readonly RecentSearch[], LibraryStoreError>;
  /** Recognized songs, newest first: Recognize's matches, on this phone only. */
  readonly listRecognizedSongs: Effect.Effect<readonly RecognizedSongRow[], LibraryStoreError>;
  /** Keeps a match (Core's `writeRecognizeMatch` text); returns Recognized songs after it. */
  readonly keepRecognizedSong: (
    match: string,
    at: number,
    trackId: number | null,
  ) => Effect.Effect<readonly RecognizedSongRow[], LibraryStoreError>;
  /** A row's Remove; returns the match it removed, for `restoreRecognizedSongs`. */
  readonly removeRecognizedSong: (
    id: number,
  ) => Effect.Effect<readonly RemovedRecognizedSong[], LibraryStoreError>;
  /** Clear history; returns the matches it removed, for `restoreRecognizedSongs`. */
  readonly clearRecognizedSongs: Effect.Effect<readonly RemovedRecognizedSong[], LibraryStoreError>;
  /** Undo of either; returns Recognized songs after it. */
  readonly restoreRecognizedSongs: (
    removed: readonly RemovedRecognizedSong[],
  ) => Effect.Effect<readonly RecognizedSongRow[], LibraryStoreError>;
}

/** The queue's and searches' part of the Library store, over its shared reads and writes. */
export const queueStore = ({ db, attempt, writeAttempt }: LibraryStoreAccess): QueueStore => {
  return {
    loadPlayback: attempt("read the saved queue", (db) => loadPlayback(db)),

    saveQueue: (write, songs) =>
      writeAttempt("save the queue", () => savePlayback(db, write, Date.now(), songs)),
    savedQueueSongs: attempt("read the queue's saved songs", loadQueueSongs),

    savePosition: (positionMs) =>
      writeAttempt("save the playback position", () =>
        savePlayback(db, { positionMs }, Date.now()),
      ),

    listRecentSearches: attempt("read recent searches", (db) => listRecentSearches(db)),

    rememberSearch: (query) =>
      writeAttempt("save the search", () => rememberSearch(db, query, Date.now())),

    rememberOpened: (result) =>
      writeAttempt("save the opened result", () => rememberOpened(db, result, Date.now())),

    removeRecentSearch: (entry) =>
      writeAttempt("remove the recent search", () => removeRecentSearch(db, entry)),

    clearRecentSearches: writeAttempt("clear recent searches", () => clearRecentSearches(db)),

    restoreRecentSearches: (cleared) =>
      writeAttempt("restore recent searches", () => restoreRecentSearches(db, cleared)),

    listRecognizedSongs: attempt("read recognized songs", (db) => listRecognizedSongs(db)),

    keepRecognizedSong: (match, at, trackId) =>
      writeAttempt("keep the recognized song", () => {
        keepRecognizedSong(db, match, at, trackId);
        return listRecognizedSongs(db);
      }),

    removeRecognizedSong: (id) =>
      writeAttempt("remove the recognized song", () => removeRecognizedSong(db, id)),

    clearRecognizedSongs: writeAttempt("clear recognized songs", () => clearRecognizedSongs(db)),

    restoreRecognizedSongs: (removed) =>
      writeAttempt("restore recognized songs", () => {
        restoreRecognizedSongs(db, removed);
        return listRecognizedSongs(db);
      }),
  };
};
