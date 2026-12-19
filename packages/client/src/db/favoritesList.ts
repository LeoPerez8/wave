/**
 * Library › Favorites as the library database holds it: the starred Library
 * songs (`listFavorites`) and the favorites without a file
 * (`selectFavoritesWithoutFile`), in one list by star date (Core's
 * `favoriteEntries`). Kept free of Expo for the store tests.
 */
import {
  favoriteEntries,
  favoritePlayKey,
  favoriteWithoutFileVideo,
  ytTrackId,
  type FavoriteEntry,
  type FavoritePlays,
  type FavoriteWithoutFile,
} from "@wave/core";
import { and, eq, isNotNull, sql } from "drizzle-orm";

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

/** The latest of [at] and what [map] holds for [key]. */
const keepLatest = <K>(map: Map<K, number>, key: K, at: number): void => {
  const held = map.get(key);
  if (held === undefined || at > held) map.set(key, at);
};

/**
 * When each song's latest counted play started, for Favorites' Last played (Core's
 * `FavoritePlays`): by track (a downloaded song's streamed plays included), by video, and by
 * recording key without its disc and track number. BlackPlayer's imported plays count, with their
 * estimated dates. Read only while Favorites is sorted by it.
 */
export const selectFavoritePlays = (db: LibraryDatabase): FavoritePlays =>
  withStreamedPlays(db, selectLatestCountedPlays(db));

/**
 * The play history's part of `selectFavoritePlays`: each track's, video's and recording key's
 * latest counted play, without the streamed plays of downloaded songs. It changes only with
 * the history, so the store keeps it until a counted play ends or plays come in.
 */
export const selectLatestCountedPlays = (db: LibraryDatabase): FavoritePlays => {
  const { playEvents } = schema;
  const latestStart = sql<number>`max(${playEvents.startedAt})`;
  const counted = eq(playEvents.counted, true);
  const byTrack = new Map<number, number>();
  for (const { id, at } of db
    .select({ id: playEvents.trackId, at: latestStart })
    .from(playEvents)
    .where(and(counted, isNotNull(playEvents.trackId)))
    .groupBy(playEvents.trackId)
    .all())
    if (id !== null) byTrack.set(id, at);
  const byVideo = new Map<string, number>();
  for (const { id, at } of db
    .select({ id: playEvents.videoId, at: latestStart })
    .from(playEvents)
    .where(and(counted, isNotNull(playEvents.videoId)))
    .groupBy(playEvents.videoId)
    .all())
    if (id !== null) byVideo.set(id, at);
  const byRecording = new Map<string, number>();
  for (const { key, at } of db
    .select({ key: playEvents.recordingKey, at: latestStart })
    .from(playEvents)
    .where(and(counted, isNotNull(playEvents.recordingKey)))
    .groupBy(playEvents.recordingKey)
    .all())
    if (key !== null) keepLatest(byRecording, favoritePlayKey(key), at);
  return { byTrack, byVideo, byRecording };
};

/**
 * [counted] (`selectLatestCountedPlays`) with each song downloaded from YT Music given the plays from
 * when it streamed: the Library's songs with a video, read each time, so a download shows
 * its plays at once. [counted] is left as it is.
 */
export const withStreamedPlays = (db: LibraryDatabase, counted: FavoritePlays): FavoritePlays => {
  const { tracks } = schema;
  const byTrack = new Map(counted.byTrack);
  for (const { id, videoId } of db
    .select({ id: tracks.id, videoId: tracks.videoId })
    .from(tracks)
    .where(isNotNull(tracks.videoId))
    .all()) {
    const at = videoId === null ? undefined : counted.byVideo.get(videoId);
    if (at !== undefined) keepLatest(byTrack, id, at);
  }
  return { ...counted, byTrack };
};
