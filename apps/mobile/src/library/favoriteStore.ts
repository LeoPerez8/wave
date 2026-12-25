import type { SongRow } from "@wave/client";
import type {
  FavoriteEntry,
  FavoriteWithoutFile,
  NewFavoriteWithoutFile,
  DislikedSong,
  ListedDislike,
} from "@wave/core";
import * as Effect from "effect/Effect";
import {
  listFavorites,
  selectFavoriteTrackIds,
  setFavorites,
  type FavoriteRow,
  type FavoritesSet,
} from "@wave/client/db/playHistory";
import { restoreStars, type RestoredStars, type UnstarredSong } from "@wave/client/db/stars";
import {
  addFavoritesWithoutFile,
  removeFavoritesWithoutFile,
  selectFavoritesWithoutFile,
} from "@wave/client/db/favoritesWithoutFile";
import { listFavoriteEntries } from "@wave/client/db/favoritesList";
import {
  removeDislikes,
  restoreDislikes,
  selectDislikedTracks,
  selectDislikes,
  selectListedDislikes,
  setDislikes,
  type DislikedTrack,
} from "@wave/client/db/dislikes";
import type { LibraryStoreAccess, LibraryStoreError } from "./libraryStoreAccess.ts";

/** The Library store's favorites, with a file or without, and dislikes. */
export interface FavoriteStore {
  /** The ids of every starred track. */
  readonly favoriteTrackIds: Effect.Effect<readonly number[], LibraryStoreError>;
  /**
   * Stars (or unstars) the tracks; those starred already keep when they were starred.
   * A star removes its song's dislike: the keys of the dislikes removed come back, and the
   * stars an unstar took off, for `restoreStars`.
   */
  readonly setFavorites: (
    trackIds: readonly number[],
    on: boolean,
  ) => Effect.Effect<FavoritesSet, LibraryStoreError>;
  /** Undo of an unstar: the songs [unstarred] are starred again since when they were. */
  readonly restoreStars: (
    unstarred: readonly UnstarredSong[],
  ) => Effect.Effect<RestoredStars, LibraryStoreError>;
  /** Starred tracks, most recently starred first, for Library › Favorites. */
  readonly listFavorites: Effect.Effect<readonly FavoriteRow[], LibraryStoreError>;
  /**
   * Library › Favorites: starred tracks and favorites without a file in one list,
   * most recently starred first (Core's `favoriteEntries`).
   */
  readonly listFavoriteEntries: Effect.Effect<
    readonly FavoriteEntry<FavoriteRow>[],
    LibraryStoreError
  >;
  /**
   * Stars songs the Library hasn't as favorites without a file (Core's
   * `NewFavoriteWithoutFile`), synced with the Wave account; each star moves
   * to the Library song once a download or scan brings it in (`saveBatch`).
   */
  readonly addFavoritesWithoutFile: (
    favorites: readonly NewFavoriteWithoutFile[],
  ) => Effect.Effect<void, LibraryStoreError>;
  /** Every favorite without a file starred, newest star first. */
  readonly listFavoritesWithoutFile: Effect.Effect<
    readonly FavoriteWithoutFile[],
    LibraryStoreError
  >;
  /**
   * Unstars the favorites without a file [ids] (`yt:<videoId>` or a recording key), and gives
   * the stars it took off, for `restoreStars`.
   */
  readonly removeFavoritesWithoutFile: (
    ids: readonly string[],
  ) => Effect.Effect<readonly UnstarredSong[], LibraryStoreError>;
  /**
   * Keeps [songs] as disliked (Core's `DislikedSong`), each by its
   * `dislikeKey`; one disliked already keeps when it was.
   */
  readonly setDislikes: (
    songs: readonly Omit<DislikedSong, "dislikedAt">[],
  ) => Effect.Effect<void, LibraryStoreError>;
  /** Forgets the dislikes kept under [keys]; returns those it removed, for `restoreDislikes`. */
  readonly removeDislikes: (
    keys: readonly string[],
  ) => Effect.Effect<readonly DislikedSong[], LibraryStoreError>;
  /** Undo of a removal: the songs [removed] are disliked again since when they were. */
  readonly restoreDislikes: (
    removed: readonly DislikedSong[],
  ) => Effect.Effect<void, LibraryStoreError>;
  /** Every dislike kept, the newest first. */
  readonly listDislikes: Effect.Effect<readonly DislikedSong[], LibraryStoreError>;
  /** Every dislike with its Library song and saved cover, as Disliked songs lists them. */
  readonly listedDislikes: Effect.Effect<readonly ListedDislike<SongRow>[], LibraryStoreError>;
  /** The Library's songs the dislikes are about, each with its video (Core's `dislikedSongs` reads them). */
  readonly dislikedTracks: Effect.Effect<readonly DislikedTrack[], LibraryStoreError>;
}

/** The favorites' and dislikes' part of the Library store, over its shared reads and writes. */
export const favoriteStore = ({ db, attempt, writeAttempt }: LibraryStoreAccess): FavoriteStore => {
  return {
    favoriteTrackIds: attempt("read favorites", (db) => selectFavoriteTrackIds(db)),

    setFavorites: (trackIds, on) =>
      writeAttempt(on ? "add favorites" : "remove favorites", () =>
        setFavorites(db, trackIds, on, Date.now()),
      ),

    restoreStars: (unstarred) =>
      writeAttempt("restore favorites", () => restoreStars(db, unstarred, Date.now())),

    listFavorites: attempt("list favorites", (db) => listFavorites(db)),

    listFavoriteEntries: attempt("list favorites", (db) => listFavoriteEntries(db)),

    addFavoritesWithoutFile: (favorites) =>
      writeAttempt("keep favorites without a file", () =>
        addFavoritesWithoutFile(db, favorites, Date.now()),
      ),

    listFavoritesWithoutFile: attempt("read favorites without a file", (db) =>
      selectFavoritesWithoutFile(db),
    ),

    removeFavoritesWithoutFile: (ids) =>
      writeAttempt("unstar favorites without a file", () =>
        removeFavoritesWithoutFile(db, ids, Date.now()),
      ),

    setDislikes: (songs) => writeAttempt("keep dislikes", () => setDislikes(db, songs, Date.now())),

    removeDislikes: (keys) =>
      writeAttempt("forget dislikes", () => removeDislikes(db, keys, Date.now())),

    restoreDislikes: (removed) =>
      writeAttempt("restore dislikes", () => restoreDislikes(db, removed, Date.now())),

    listDislikes: attempt("read dislikes", (db) => selectDislikes(db)),
    listedDislikes: attempt("read listed dislikes", (db) => selectListedDislikes(db)),
    dislikedTracks: attempt("read the disliked songs' tracks", (db) => selectDislikedTracks(db)),
  };
};
