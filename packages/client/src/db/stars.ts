/**
 * Favorites star songs (#2473; docs/spec.md, Favorites): `song_stars` holds one star per song
 * (`songs.ts`), a tombstone once unstarred, so a song's star outlives its files: deleting a
 * starred song's download keeps it starred, and downloading it again finds the same song. A
 * Library file is starred when its song is (the `favorites` view). When two songs merge, their
 * stars become one (Core's `mergeSongStars`). Kept free of Expo for the store tests.
 */
import {
  mergeSongStars,
  parseTrackId,
  recordingKeyAlias,
  videoAlias,
  type SongStar,
} from "@wave/core";
import { and, eq, inArray, sql } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";
import { stamped, stampedOnItsOwn } from "./sync.ts";

/** A song's star before it was unstarred: what Undo puts back (`restoreStars`). */
export interface UnstarredSong {
  readonly songId: number;
  /** When it was starred. */
  readonly addedAt: number;
}

/** What `restoreStars` starred: the songs' Library files, and the videos of those without one. */
export interface RestoredStars {
  readonly trackIds: readonly number[];
  readonly videoIds: readonly string[];
}

/**
 * Stars ([on]) or unstars the songs [songIds], stamping each star that changes. A song starred
 * already keeps when it was starred; unstarring leaves a tombstone, and starring again brings
 * it back, starred at [addedAt]. Returns the stars it took off, for Undo.
 */
export const starSongs = (
  db: LibraryDatabase,
  songIds: readonly number[],
  on: boolean,
  now: number,
  addedAt: number = now,
): UnstarredSong[] => {
  const t = schema.songStars;
  const unstarred: UnstarredSong[] = [];
  for (const some of chunks([...new Set(songIds)])) {
    if (on)
      db.insert(t)
        .values(some.map((songId) => ({ songId, addedAt, changedAt: now })))
        .onConflictDoUpdate({
          target: t.songId,
          set: { addedAt, deleted: false, ...stamped(t, now) },
          setWhere: eq(t.deleted, true),
        })
        .run();
    else
      unstarred.push(
        ...db
          .update(t)
          .set({ deleted: true, ...stamped(t, now) })
          .where(and(inArray(t.songId, some), eq(t.deleted, false)))
          .returning({ songId: t.songId, addedAt: t.addedAt })
          .all(),
      );
  }
  return unstarred;
};

/**
 * Undo of an unstar: the songs [unstarred] are starred again since when they were, stamped
 * now so the Wave account takes it over the unstar.
 */
export const restoreStars = (
  db: LibraryDatabase,
  unstarred: readonly UnstarredSong[],
  now: number,
): RestoredStars =>
  db.transaction((tx) => {
    const t = schema.songStars;
    for (const { songId, addedAt } of unstarred)
      tx.update(t)
        .set({ addedAt, deleted: false, ...stamped(t, now) })
        .where(eq(t.songId, songId))
        .run();
    const files = chunks(unstarred.map(({ songId }) => songId)).flatMap((ids) =>
      tx
        .select({ trackId: schema.favorites.trackId, songId: schema.favorites.songId })
        .from(schema.favorites)
        .where(and(inArray(schema.favorites.songId, ids), eq(schema.favorites.deleted, false)))
        .all(),
    );
    const filed = new Set(files.map(({ songId }) => songId));
    return {
      trackIds: files.map(({ trackId }) => trackId),
      videoIds: unstarred
        .filter(({ songId }) => !filed.has(songId))
        .flatMap(({ songId }) =>
          tx
            .all<{ videoId: string }>(
              sql`SELECT substr(alias, 3) AS "videoId" FROM song_aliases
                WHERE song_id = ${songId} AND substr(alias, 1, 2) = ${"v:"}`,
            )
            .map(({ videoId }) => videoId),
        ),
    };
  });

/**
 * Sends the live stars of the songs [songIds] up again, unchanged: stamped just after their
 * last change (`stampedOnItsOwn`), so an unstar made on any phone since that one wins.
 */
export const resendStars = (db: LibraryDatabase, songIds: readonly number[]): void => {
  const t = schema.songStars;
  for (const some of chunks([...new Set(songIds)]))
    db.update(t)
      .set(stampedOnItsOwn(t))
      .where(and(inArray(t.songId, some), eq(t.deleted, false)))
      .run();
};

const readStar = (db: LibraryDatabase, songId: number): SongStar | undefined => {
  const t = schema.songStars;
  return db
    .select({
      addedAt: t.addedAt,
      changedAt: t.changedAt,
      phoneId: t.phoneId,
      deleted: t.deleted,
      pushed: t.pushed,
      syncId: t.syncId,
    })
    .from(t)
    .where(eq(t.songId, songId))
    .get();
};

/**
 * The databases known to have `song_stars`: an upgrade links songs (migration `0086_songs`)
 * before it makes them.
 */
const withStars = new WeakSet<LibraryDatabase>();

export const hasStars = (db: LibraryDatabase): boolean => {
  if (withStars.has(db)) return true;
  const held =
    db.all(sql`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'song_stars'`).length >
      0 ||
    db.all(sql`SELECT 1 FROM sqlite_temp_master WHERE type = 'table' AND name = 'song_stars'`)
      .length > 0;
  if (held) withStars.add(db);
  return held;
};

/**
 * Gives the song [songId] the star [star]: as it is when the song has none, else one star
 * with the song's own (Core's `mergeSongStars`). An id the Wave account may still hold a live
 * star under that the star no longer speaks for goes up as a removal (`sync_removals`).
 */
export const addStar = (db: LibraryDatabase, songId: number, star: SongStar): void => {
  const t = schema.songStars;
  const held = readStar(db, songId);
  if (held === undefined) {
    db.insert(t)
      .values({ songId, ...star })
      .run();
    return;
  }
  const { star: merged, removed } = mergeSongStars(held, star);
  db.update(t).set(merged).where(eq(t.songId, songId)).run();
  if (removed === null) return;
  const gone = removed === held.syncId ? held : star;
  const values = {
    changedAt: sql<number>`max(${Date.now()}, ${gone.changedAt + 1})`,
    phoneId: schema.thisPhoneId(),
  };
  db.insert(schema.syncRemovals)
    .values({ kind: "favorites", id: removed, ...values })
    .onConflictDoUpdate({ target: [schema.syncRemovals.kind, schema.syncRemovals.id], set: values })
    .run();
};

/**
 * Merges the stars of the songs [merged] into the song [into]'s (`addStar`), as the songs
 * merge: one star, its id on the Wave account kept.
 */
export const mergeStars = (db: LibraryDatabase, into: number, merged: readonly number[]): void => {
  if (merged.length === 0 || !hasStars(db)) return;
  for (const id of merged) {
    const held = readStar(db, id);
    if (held === undefined) continue;
    db.delete(schema.songStars).where(eq(schema.songStars.songId, id)).run();
    addStar(db, into, held);
  }
};

/** The recording keys of the song `song_stars.song_id`'s Library files, as SQL. */
const FILE_KEYS = sql`SELECT t.recording_key FROM song_files AS f JOIN tracks AS t ON t.id = f.track_id
  WHERE f.song_id = song_stars.song_id AND t.recording_key IS NOT NULL`;

/**
 * The song [songId] has a Library file now: its star, pushed under an id none of its files
 * has (a YT Music song's video, a deleted file's key; not one the account still has as a song,
 * another phone's file of this one), goes up again under a file's key (Core's `starWireId`), the
 * id it leaves as a removal. A download isn't a change to the favorite, so the move is stamped
 * just after the star's last change (`stampedOnItsOwn`): an unstar made on another phone since
 * that one wins.
 */
export const starFiled = (db: LibraryDatabase, songId: number): void => {
  // Looked up first: most files' songs have no such star, and the write reads the phone's id.
  const moved = sql`song_id = ${songId} AND NOT deleted AND pushed AND sync_id IS NOT NULL
    AND EXISTS (${FILE_KEYS}) AND sync_id NOT IN (${FILE_KEYS})
    AND NOT EXISTS (SELECT 1 FROM account_songs WHERE recording_key = sync_id AND NOT deleted)`;
  if (db.all(sql`SELECT 1 FROM song_stars WHERE ${moved}`).length === 0) return;
  db.update(schema.songStars).set(stampedOnItsOwn(schema.songStars)).where(moved).run();
};

/** The id a starred song without a file is listed under when it has no other (`favoriteId`). */
const SONG_PREFIX = "song:";

/** The id a starred song without a file is listed under, for one with no id on the account. */
export const songFavoriteId = (songId: number): string => `${SONG_PREFIX}${songId}`;

/**
 * The song a favorite's id names: the id the Wave account holds its star under, a YT Music
 * song's `yt:<videoId>`, a Library song's Track id, a recording key, or `songFavoriteId`'s.
 * Null when no song is it.
 */
export const songOfFavoriteId = (db: LibraryDatabase, id: string): number | null => {
  if (id.startsWith(SONG_PREFIX)) {
    const songId = Number(id.slice(SONG_PREFIX.length));
    return Number.isInteger(songId) ? songId : null;
  }
  const ref = parseTrackId(id);
  const found =
    ref?.kind === "library"
      ? sql`SELECT song_id FROM song_files WHERE track_id = ${ref.id}`
      : sql`SELECT song_id FROM song_aliases WHERE alias = ${
          ref?.kind === "yt" ? videoAlias(ref.videoId) : recordingKeyAlias(id)
        }`;
  // The star held under the id first, then the song the id names.
  return (
    db.all<{ songId: number }>(
      sql`SELECT song_id AS "songId" FROM song_stars WHERE sync_id = ${id}
        UNION ALL SELECT * FROM (${found} ORDER BY song_id LIMIT 1) LIMIT 1`,
    )[0]?.songId ?? null
  );
};

/** The starred ones of the Library files [trackIds], each with its song (the `favorites` view). */
export const starredFiles = (
  db: LibraryDatabase,
  trackIds: readonly number[],
): { trackId: number; songId: number }[] => {
  const { favorites } = schema;
  return chunks(trackIds).flatMap((ids) =>
    db
      .select({ trackId: favorites.trackId, songId: favorites.songId })
      .from(favorites)
      .where(and(inArray(favorites.trackId, ids), eq(favorites.deleted, false)))
      .all(),
  );
};

/** Whether the song [songId] is starred. */
export const songStarred = (db: LibraryDatabase, songId: number): boolean =>
  db.all(sql`SELECT 1 FROM song_stars WHERE song_id = ${songId} AND NOT deleted`).length > 0;
