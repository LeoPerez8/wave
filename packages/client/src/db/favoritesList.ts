/**
 * Library › Favorites as the library database holds it: the starred songs (`stars.ts`), those
 * with a Library file as their file (`listFavorites`) and the rest as the song they stream
 * (`selectFavoritesWithoutFile`), in one list by star date (Core's `favoriteEntries`). Each
 * starred song is listed once. Kept free of Expo for the store tests.
 */
import {
  favoriteEntries,
  favoritePlayKey,
  type FavoriteEntry,
  type FavoritePlays,
} from "@wave/core";
import { and, eq, isNotNull, sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { selectFavoritesWithoutFile } from "./favoritesWithoutFile.ts";
import { listFavorites, type FavoriteRow } from "./playHistory.ts";
import * as schema from "./schema.ts";

/** Every starred song, newest star first. */
export const listFavoriteEntries = (db: LibraryDatabase): FavoriteEntry<FavoriteRow>[] =>
  favoriteEntries(listFavorites(db), selectFavoritesWithoutFile(db));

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
  const counted = and(eq(playEvents.counted, true), eq(playEvents.removed, false));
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
