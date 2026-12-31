/**
 * Music videos' originals (docs/spec.md, Library Health › Swapped for You): the searches for
 * them the index keeps (`video_originals`), the music videos Wave looks for an original of (live
 * playlist entries and Library files), and the swap of an entry for its original and its Undo.
 * Core decides what is searched and what swaps (`originalSearchesDue`, `entrySwapsDue`); this
 * reads and writes. A swap and an Undo are entry changes, stamped so they sync like any other,
 * collaborative playlists included; the entry keeps its sync id, place, date and adder. A swap,
 * made on its own, is stamped just after the entry's last change, so an Undo (or any change made
 * by hand) on another phone wins over it even when this phone swapped later (spec decision 5).
 */
import {
  UNKNOWN_ALBUM,
  entrySwapOf,
  readPlaylistYtSong,
  writePlaylistYtSong,
  type EntrySwap,
  type EntrySwapWrite,
  type MusicVideo,
  type OriginalSearch,
  type SwappableEntry,
  type YtAlbumSong,
} from "@wave/core";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";

import { readCredits } from "./credits.ts";
import type { LibraryDatabase } from "./database.ts";
import { linkItemsFirst, songsOfItems, songsTakeVideo } from "./playlistItemSongs.ts";
import { storedMatchTitle } from "./playlistMatchTitles.ts";
import * as schema from "./schema.ts";
import { stamped, stampedOnItsOwn } from "./sync.ts";

/** Every search for an original the index keeps, by video id. */
export const selectOriginalSearches = (db: LibraryDatabase): Map<string, OriginalSearch> =>
  new Map(
    db
      .select()
      .from(schema.videoOriginals)
      .all()
      .map((row) => [
        row.videoId,
        {
          at: row.searchedAt,
          found: row.original === null ? null : readPlaylistYtSong(row.original),
        },
      ]),
  );

/** Keeps what the search for [videoId]'s original found at [at]: the original, or null for a miss. */
export const keepOriginalSearch = (
  db: LibraryDatabase,
  videoId: string,
  at: number,
  found: YtAlbumSong | null,
): void => {
  const original = found === null ? null : writePlaylistYtSong(found);
  db.insert(schema.videoOriginals)
    .values({ videoId, searchedAt: at, original })
    .onConflictDoUpdate({
      target: schema.videoOriginals.videoId,
      set: { searchedAt: at, original },
    })
    .run();
};

/** Whether the stored song holds a music video, by its kind, or a swap's marks. */
const VIDEO_KINDS = sql`json_extract(${schema.playlistItems.ytSong}, '$.videoType')
  IN ('MUSIC_VIDEO_TYPE_OMV', 'MUSIC_VIDEO_TYPE_UGC')`;

/** Live entries (not removed) of live playlists (not deleted) holding a YT Music song. */
const liveStreamEntry = and(
  eq(schema.playlistItems.deleted, false),
  eq(schema.playlists.deleted, false),
  isNotNull(schema.playlistItems.ytSong),
  sql`json_valid(${schema.playlistItems.ytSong})`,
);

/** A live entry holding a music video, with its sync id and playlist. */
export interface VideoEntry extends SwappableEntry {
  readonly syncId: string;
  readonly playlistId: number;
  readonly playlistName: string;
}

/**
 * The live entries of live playlists that hold a music video (official or a user upload), with
 * their stored song: what the swap reads. Removed entries and deleted playlists are left out.
 */
export const selectVideoEntries = (db: LibraryDatabase): VideoEntry[] => {
  const { playlists, playlistItems } = schema;
  return db
    .select({
      itemId: playlistItems.id,
      ytSong: sql<string>`${playlistItems.ytSong}`,
      syncId: playlistItems.syncId,
      playlistId: playlistItems.playlistId,
      playlistName: playlists.name,
    })
    .from(playlistItems)
    .innerJoin(playlists, eq(playlistItems.playlistId, playlists.id))
    .where(and(liveStreamEntry, VIDEO_KINDS))
    .all();
};

/** A Library file that is a music video (its `video_type`, recorded or inferred), as the search reads it. */
export interface LibraryVideo extends MusicVideo {
  readonly trackId: number;
}

/** The Library files that are a music video: official, a user upload, or inferred (`video`). */
export const selectLibraryVideos = (db: LibraryDatabase): LibraryVideo[] => {
  const { tracks, albums } = schema;
  return db
    .select({
      trackId: tracks.id,
      videoId: sql<string>`${tracks.videoId}`,
      title: tracks.title,
      artist: tracks.artistCredit,
      artists: tracks.artistCredits,
      album: albums.title,
      durationMs: tracks.durationMs,
    })
    .from(tracks)
    .innerJoin(albums, eq(tracks.albumId, albums.id))
    .where(
      and(
        isNotNull(tracks.videoId),
        isNotNull(tracks.path),
        inArray(tracks.videoType, ["omv", "ugc", "video"]),
      ),
    )
    .all()
    .map((row) => ({
      trackId: row.trackId,
      videoId: row.videoId,
      title: row.title,
      artists: readCredits(row.artist, row.artists),
      album: row.album === UNKNOWN_ALBUM ? null : row.album,
      durationMs: row.durationMs > 0 ? row.durationMs : null,
    }));
};

/** What a swap or an Undo changed: the entries rewritten and their playlists. */
export interface EntrySwapsWritten {
  readonly swapped: number;
  readonly playlistIds: readonly number[];
}

/**
 * Writes [writes] (Core's `entrySwapsDue`), each stamped just after the entry's last change
 * (`stampedOnItsOwn`) so it syncs below any change made by hand: the entry's stored song becomes
 * the original where it still holds what was read (a change since, from here or the account,
 * wins). Its song takes the original's video, as a search's answer does; its playlist changes
 * at [now].
 */
export const swapEntries = (
  db: LibraryDatabase,
  writes: readonly EntrySwapWrite[],
  now: number,
): EntrySwapsWritten =>
  rewriteEntries(
    db,
    writes.map(({ itemId, from, ytSong, original }) => ({ itemId, from, ytSong, takes: original })),
    now,
    true,
  );

/**
 * Rewrites each of [writes]' entries to its new stored song where it still holds what was read
 * ([from]), stamped at [now] so it syncs (just after its last change when made [onItsOwn]); an
 * entry whose song [takes] a video streams it from now on. Their playlists change at [now] too.
 * Library Health's playlist writes take it as well.
 */
export const rewriteEntries = (
  db: LibraryDatabase,
  writes: readonly {
    readonly itemId: number;
    readonly from: string;
    readonly ytSong: string;
    readonly takes: YtAlbumSong | null;
  }[],
  now: number,
  onItsOwn = false,
): EntrySwapsWritten =>
  db.transaction((tx) => {
    const { playlists, playlistItems } = schema;
    const playlistIds = new Set<number>();
    const stamp = onItsOwn ? stampedOnItsOwn(playlistItems) : stamped(playlistItems, now);
    let swapped = 0;
    for (const { itemId, from, ytSong, takes } of writes) {
      linkItemsFirst(tx, [itemId], takes ?? readPlaylistYtSong(ytSong));
      const songs = songsOfItems(tx, [itemId]);
      const written = tx
        .update(playlistItems)
        .set({ ytSong, matchTitle: storedMatchTitle(ytSong), ...stamp })
        .where(
          and(
            eq(playlistItems.id, itemId),
            eq(playlistItems.deleted, false),
            eq(playlistItems.ytSong, from),
          ),
        )
        .returning({ playlistId: playlistItems.playlistId })
        .all();
      const [row] = written;
      if (row === undefined) continue;
      swapped += 1;
      playlistIds.add(row.playlistId);
      if (takes !== null) songsTakeVideo(tx, songs, takes);
    }
    if (playlistIds.size > 0)
      tx.update(playlists)
        .set({ updatedAt: now })
        .where(inArray(playlists.id, [...playlistIds]))
        .run();
    return { swapped, playlistIds: [...playlistIds] };
  });

/** A swap Swapped for You lists: Core's `EntrySwap` with its playlist's name. */
export interface ListedEntrySwap extends EntrySwap {
  readonly playlistName: string;
}

/** The entries swapped on their own that still hold their original, in live playlists. */
export const selectEntrySwaps = (db: LibraryDatabase): ListedEntrySwap[] => {
  const { playlists, playlistItems } = schema;
  return db
    .select({
      syncId: playlistItems.syncId,
      playlistId: playlistItems.playlistId,
      playlistName: playlists.name,
      ytSong: sql<string>`${playlistItems.ytSong}`,
    })
    .from(playlistItems)
    .innerJoin(playlists, eq(playlistItems.playlistId, playlists.id))
    .where(
      and(liveStreamEntry, sql`json_type(${playlistItems.ytSong}, '$.swappedFrom') = 'object'`),
    )
    .all()
    .flatMap((row) => {
      const swap = entrySwapOf(row.syncId, row.playlistId, row.ytSong);
      return swap === null ? [] : [{ ...swap, playlistName: row.playlistName }];
    });
};

/**
 * Undo of the swap of the entry [syncId]: it holds [ytSong] (Core's `undoEntrySwap`, the video
 * marked so no phone swaps it again), stamped at [now] so the mark syncs. Nothing changes when
 * the entry no longer holds the swap.
 */
export const undoEntrySwapWrite = (
  db: LibraryDatabase,
  syncId: string,
  ytSong: string,
  now: number,
): EntrySwapsWritten => {
  const row = db
    .select({ itemId: schema.playlistItems.id, from: schema.playlistItems.ytSong })
    .from(schema.playlistItems)
    .where(eq(schema.playlistItems.syncId, syncId))
    .get();
  if (row?.from == null || entrySwapOf(syncId, 0, row.from) === null)
    return { swapped: 0, playlistIds: [] };
  return rewriteEntries(db, [{ itemId: row.itemId, from: row.from, ytSong, takes: null }], now);
};
