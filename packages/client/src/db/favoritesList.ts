/**
 * Library › Favorites as the library database holds it: the starred Library
 * songs (`listFavorites`) and the favorites without a file
 * (`selectFavoritesWithoutFile`), in one list by star date (Core's
 * `favoriteEntries`). Kept free of Expo for the store tests.
 */
import {
  favoriteEntries,
  favoriteWithoutFileVideo,
  ytTrackId,
  type FavoriteEntry,
  type FavoriteWithoutFile,
} from "@wave/core";
import { eq } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { selectFavoritesWithoutFile } from "./favoritesWithoutFile.ts";
import { listFavorites, type FavoriteRow } from "./playHistory.ts";
import * as schema from "./schema.ts";

/** [favorites], newest first, with only the first-starred of those streaming one video. */
const oncePerVideo = (favorites: readonly FavoriteWithoutFile[]): FavoriteWithoutFile[] => {
  const seen = new Set<string>();
  return favorites
    .toReversed()
    .filter((favorite) => {
      const videoId = favoriteWithoutFileVideo(favorite);
      if (videoId === null) return true;
      if (seen.has(videoId)) return false;
      seen.add(videoId);
      return true;
    })
    .toReversed();
};

/**
 * Every favorite, newest star first. A favorite without a file whose song a
 * starred Library song already is (by its video or recording key) shows
 * once, as the Library song: the save that brought the song in moves its
 * star, and this covers a star the Wave account sent before that. Two
 * favorites without a file of one video (one kept under a recording key,
 * one starred on another phone) show once, as the one starred first.
 */
export const listFavoriteEntries = (db: LibraryDatabase): FavoriteEntry<FavoriteRow>[] => {
  const library = listFavorites(db);
  const withoutFile = oncePerVideo(selectFavoritesWithoutFile(db));
  if (withoutFile.length === 0) return favoriteEntries(library, withoutFile);
  const { favorites, tracks } = schema;
  const starred = db
    .select({ videoId: tracks.videoId, recordingKey: tracks.recordingKey })
    .from(favorites)
    .innerJoin(tracks, eq(favorites.trackId, tracks.id))
    .where(eq(favorites.deleted, false))
    .all();
  const held = new Set(
    starred.flatMap(({ videoId, recordingKey }) => [
      ...(videoId === null ? [] : [ytTrackId(videoId)]),
      ...(recordingKey === null ? [] : [recordingKey]),
    ]),
  );
  return favoriteEntries(
    library,
    withoutFile.filter((favorite) => {
      const videoId = favoriteWithoutFileVideo(favorite);
      return !held.has(favorite.id) && (videoId === null || !held.has(ytTrackId(videoId)));
    }),
  );
};
