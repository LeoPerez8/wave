import type { TasteHistory } from "@wave/core";
import {
  tastePlaysPage,
  tasteFavoritesPage,
  tasteFavoritesWithoutFile,
  tasteDownloadsPage,
  tasteArtistsPage,
  tasteRevision,
  watchTasteSources,
} from "@wave/client/db/tastePages";
import type { GraphPlayCursor } from "@wave/client/db/artistGraph";
import * as Effect from "effect/Effect";
import { tasteHistory } from "@wave/client/db/taste";
import { LibraryStoreError, type LibraryStoreAccess } from "./libraryStoreAccess.ts";

/** The Library store's taste sources, and the stamp of the writes to them. */
export interface TasteStore {
  /** The plays, stars and downloads Core's taste profile is derived from (`db/taste.ts`). */
  readonly tasteHistory: Effect.Effect<TasteHistory, LibraryStoreError>;
  /** Constant-size stamp of writes to what the taste reads (`db/tastePages.ts#watchTasteSources`). */
  readonly tasteRevision: Effect.Effect<string, LibraryStoreError>;
  /**
   * Re-files an upgrade's credits, keys its songs and their titles, and starts the taste
   * sources' write stamp: once, after the first screen settles, not while the layer builds.
   */
  readonly startupUpkeep: Effect.Effect<void, LibraryStoreError>;
  /** ti-compatible taste projections for the subsequent #593 source migration. */
  /** Artist identity only; unused orphan identities cannot affect the song mapper. */
  readonly tasteArtistsPage: (
    after: number,
  ) => Effect.Effect<ReturnType<typeof tasteArtistsPage>, LibraryStoreError>;
  readonly tastePlaysPage: (
    after: GraphPlayCursor,
  ) => Effect.Effect<ReturnType<typeof tastePlaysPage>, LibraryStoreError>;
  readonly tasteFavoritesPage: (
    after: number,
  ) => Effect.Effect<ReturnType<typeof tasteFavoritesPage>, LibraryStoreError>;
  /** The favorites without a file, with their songs' artists: bounded by the account's favorites. */
  readonly tasteFavoritesWithoutFile: Effect.Effect<
    ReturnType<typeof tasteFavoritesWithoutFile>,
    LibraryStoreError
  >;
  readonly tasteDownloadsPage: (
    after: number,
  ) => Effect.Effect<ReturnType<typeof tasteDownloadsPage>, LibraryStoreError>;
}

/** The taste's part of the Library store, over its shared reads and writes. */
export const tasteStore = ({ db, attempt }: LibraryStoreAccess): TasteStore => {
  // The taste sources' write stamp, made on its first read or by the upkeep, whichever is first.
  let tasteWatched = false;
  const watchTaste = Effect.try({
    try: () => {
      if (tasteWatched) return;
      watchTasteSources(db);
      tasteWatched = true;
    },
    catch: (cause) => new LibraryStoreError({ operation: "watch the taste sources", cause }),
  });
  // The taste sources' write stamp used to be made while the first `appRuntime` use built this
  // layer, on the JS thread before the first screen (#1359): a startup job makes it once the
  // first screen settles (`app/_layout.tsx`, "libraryUpkeep"), or the first taste read does.
  let upkept = false;
  const startupUpkeep = Effect.gen(function* () {
    if (upkept) return;
    upkept = true;
    yield* watchTaste;
  });

  return {
    tasteHistory: attempt(
      "read the taste history",
      (db) => tasteHistory(db),
      (result) => result.plays.length + result.favorites.length + result.downloads.length,
    ),

    tasteRevision: Effect.flatMap(watchTaste, () =>
      attempt("read the taste source revision", (db) => tasteRevision(db)),
    ),
    startupUpkeep,
    tasteArtistsPage: (after) =>
      attempt("read a taste artist page", (db) => tasteArtistsPage(db, after)),
    tastePlaysPage: (after) => attempt("read a taste play page", (db) => tastePlaysPage(db, after)),
    tasteFavoritesPage: (after) =>
      attempt("read a taste favorite page", (db) => tasteFavoritesPage(db, after)),
    tasteFavoritesWithoutFile: attempt("read the taste favorites without a file", (db) =>
      tasteFavoritesWithoutFile(db),
    ),
    tasteDownloadsPage: (after) =>
      attempt("read a taste download page", (db) => tasteDownloadsPage(db, after)),
  };
};
