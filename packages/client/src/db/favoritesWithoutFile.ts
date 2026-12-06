/**
 * Favorites without a file (`schema.favoritesWithoutFile`, Core's
 * `FavoriteWithoutFile`): favorites of songs this phone's Library doesn't
 * have, kept with their song and synced with the Wave account
 * (`db/syncRows.ts`). Starring one keeps it (`addFavoritesWithoutFile`),
 * unstarring leaves a tombstone (`removeFavoritesWithoutFile`); `saveBatch`,
 * where downloads and scans write songs to the Library, moves the star of
 * each song it brings in to the Library song (`settleFavoritesWithoutFile`).
 * Kept free of Expo for the store tests.
 */
import {
  favoriteWithoutFileVideo,
  parseTrackId,
  readPlaylistEntrySong,
  settleFavoritesWithoutFile as settle,
  writePlaylistEntrySong,
  type EnteringSong,
  type FavoriteWithoutFile,
  type NewFavoriteWithoutFile,
} from "@wave/core";
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { setFavorites } from "./playHistory.ts";
import * as schema from "./schema.ts";
import { stamped } from "./sync.ts";

/** SQLite caps the variables in one statement; batches stay well under it. */
const BATCH = 200;

/** The video a kept favorite's song streams (null for an unsearched song), as SQL. */
const keptVideo = sql<
  string | null
>`json_extract(${schema.favoritesWithoutFile.song}, '$.videoId')`;

/**
 * Stars [favorites] as favorites without a file, each once by its id. One
 * starred already keeps its star date and takes the song as given now; one
 * unstarred before is starred again at [now]. A video another starred one
 * streams already (a song that left the Library, kept under its recording
 * key) stays that one's: it isn't starred twice. Each change waits to go up
 * to the Wave account.
 */
export const addFavoritesWithoutFile = (
  db: LibraryDatabase,
  favorites: readonly NewFavoriteWithoutFile[],
  now: number,
): void => {
  const t = schema.favoritesWithoutFile;
  const rows = [
    ...new Map(
      favorites.map((favorite) => [
        favorite.id,
        {
          favoriteId: favorite.id,
          song: writePlaylistEntrySong(favorite.song),
          addedAt: now,
          changedAt: now,
        },
      ]),
    ).values(),
  ];
  if (rows.length === 0) return;
  const videos = new Map(
    favorites.map((favorite) => [favorite.id, favoriteWithoutFileVideo(favorite)]),
  );
  db.transaction((tx) => {
    for (const row of rows) {
      const held = tx
        .select({ song: t.song, deleted: t.deleted })
        .from(t)
        .where(eq(t.favoriteId, row.favoriteId))
        .get();
      if (held !== undefined && !held.deleted && held.song === row.song) continue;
      const video = videos.get(row.favoriteId);
      if (
        video != null &&
        tx
          .select({ id: t.favoriteId })
          .from(t)
          .where(and(eq(keptVideo, video), ne(t.favoriteId, row.favoriteId), eq(t.deleted, false)))
          .get() !== undefined
      )
        continue;
      tx.insert(t)
        .values(row)
        .onConflictDoUpdate({
          target: t.favoriteId,
          set: {
            song: row.song,
            ...(held?.deleted === true ? { addedAt: now, deleted: false } : {}),
            ...stamped(t, now),
          },
        })
        .run();
    }
  });
};

/**
 * Unstars the favorites without a file [ids]: each stays as a tombstone that
 * goes up to the Wave account. A YT Music song's id (`yt:<videoId>`) also
 * unstars any other that streams its video, such as a song that left the
 * Library, kept under its recording key. Ids not starred are left alone.
 */
export const removeFavoritesWithoutFile = (
  db: LibraryDatabase,
  ids: readonly string[],
  now: number,
): void => {
  const t = schema.favoritesWithoutFile;
  const unique = [...new Set(ids)];
  if (unique.length === 0) return;
  const videos = unique.flatMap((id) => {
    const ref = parseTrackId(id);
    return ref?.kind === "yt" ? [ref.videoId] : [];
  });
  db.transaction((tx) => {
    for (let start = 0; start < unique.length; start += BATCH) {
      tx.update(t)
        .set({ deleted: true, ...stamped(t, now) })
        .where(and(inArray(t.favoriteId, unique.slice(start, start + BATCH)), eq(t.deleted, false)))
        .run();
    }
    for (let start = 0; start < videos.length; start += BATCH) {
      tx.update(t)
        .set({ deleted: true, ...stamped(t, now) })
        .where(and(inArray(keptVideo, videos.slice(start, start + BATCH)), eq(t.deleted, false)))
        .run();
    }
  });
};

/** A kept row as Core's `FavoriteWithoutFile`, or null when its song can't be read. */
const favoriteOf = (row: {
  readonly favoriteId: string;
  readonly song: string;
  readonly addedAt: number;
}): FavoriteWithoutFile | null => {
  const song = readPlaylistEntrySong(row.song);
  return song === null ? null : { id: row.favoriteId, song, addedAt: row.addedAt };
};

/** Every favorite without a file starred (not the unstarred), newest star first. */
export const selectFavoritesWithoutFile = (db: LibraryDatabase): FavoriteWithoutFile[] => {
  const t = schema.favoritesWithoutFile;
  return db
    .select({ favoriteId: t.favoriteId, song: t.song, addedAt: t.addedAt })
    .from(t)
    .where(eq(t.deleted, false))
    .orderBy(desc(t.addedAt), desc(t.favoriteId))
    .all()
    .flatMap((row) => favoriteOf(row) ?? []);
};

/** The favorite without a file [id] (`yt:<videoId>` or a recording key), or null when it isn't starred. */
export const selectFavoriteWithoutFile = (
  db: LibraryDatabase,
  id: string,
): FavoriteWithoutFile | null => {
  const t = schema.favoritesWithoutFile;
  const row = db
    .select({ favoriteId: t.favoriteId, song: t.song, addedAt: t.addedAt })
    .from(t)
    .where(and(eq(t.favoriteId, id), eq(t.deleted, false)))
    .get();
  return row === undefined ? null : favoriteOf(row);
};

/**
 * Moves the stars of the favorites without a file that [songs], just
 * written to the Library, are (Core's `settleFavoritesWithoutFile`) to those
 * songs, with the same star date, and leaves each settled favorite as a
 * tombstone, in [db]'s transaction. A song starred already keeps its star.
 * Returns the tracks that hold the moved stars.
 *
 * A tombstone under a recording key stays on this phone: the account keeps a
 * Library favorite and a favorite without a file of one song under the same
 * key, so sending it would unstar the file other phones have starred, when
 * the song came in under another key (a download tagged as another release).
 */
export const settleFavoritesWithoutFile = (
  db: LibraryDatabase,
  songs: readonly EnteringSong[],
  now: number,
): readonly number[] => {
  if (songs.length === 0) return [];
  const t = schema.favoritesWithoutFile;
  if (
    db.select({ id: t.favoriteId }).from(t).where(eq(t.deleted, false)).limit(1).get() === undefined
  )
    return [];
  const { star, settled } = settle(selectFavoritesWithoutFile(db), songs);
  if (settled.length === 0) return [];
  const byDate = new Map<number, number[]>();
  for (const { trackId, addedAt } of star)
    byDate.set(addedAt, [...(byDate.get(addedAt) ?? []), trackId]);
  for (const [addedAt, trackIds] of byDate) setFavorites(db, trackIds, true, now, addedAt);
  removeFavoritesWithoutFile(db, settled, now);
  const keys = settled.filter((id) => parseTrackId(id)?.kind !== "yt");
  for (let start = 0; start < keys.length; start += BATCH) {
    db.update(t)
      .set({ pushed: true })
      .where(and(inArray(t.favoriteId, keys.slice(start, start + BATCH)), eq(t.deleted, true)))
      .run();
  }
  return star.map(({ trackId }) => trackId);
};
