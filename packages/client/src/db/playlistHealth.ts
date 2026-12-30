/**
 * Library Health's Playlists section (docs/spec.md, Library Health › Playlists): every live
 * playlist entry as the section counts it, and the writes behind its buttons. Core decides what
 * each entry counts as and what each write holds (`playlistHealthEntry`, `markVideoGone`,
 * `searchAgainSong`, `otherVersionOf`); this reads and writes. Every write is an entry change,
 * stamped so the Wave account carries it to the other phones, collaborative playlists included.
 */
import {
  markVideoGone,
  onlineOnlyPlaylists,
  playlistHealth,
  playlistHealthEntry,
  searchAgainSong,
  unmarkVideoGone,
  writePlaylistEntrySong,
  type OnlineOnlyPlaylist,
  type PlaylistHealth,
  type PlaylistHealthItem,
  type YtAlbumSong,
} from "@wave/core";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";
import { stamped } from "./sync.ts";
import { rewriteEntries } from "./videoOriginals.ts";

const { playlistItems, playlists, tracks } = schema;

/** Live entries (not removed) of live playlists (not deleted). */
const liveEntry = and(eq(playlistItems.deleted, false), eq(playlists.deleted, false));

/** The rows whose [column] is one of [ids], as one bound value however many they are. */
const among = (
  column: typeof playlistItems.playlistId | typeof playlistItems.trackId,
  ids: readonly number[],
) => sql`${column} IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`;

/**
 * Every live playlist with what its count depends on: its name, and its entries' revision
 * (`playlistRevisions`, which every write to them raises). One row a playlist, so telling which
 * playlists changed since they were counted reads none of their entries.
 */
export const selectPlaylistCountMarks = (db: LibraryDatabase) =>
  db
    .select({
      id: playlists.id,
      name: playlists.name,
      revision: sql<number>`coalesce(${schema.playlistRevisions.revision}, 0)`,
    })
    .from(playlists)
    .leftJoin(schema.playlistRevisions, eq(schema.playlistRevisions.playlistId, playlists.id))
    .where(eq(playlists.deleted, false))
    .orderBy(asc(playlists.id))
    .all();

/**
 * The playlists with a live entry playing one of the Library's [trackIds] (null: any Library
 * song), whose rows show that song's title, artist and length.
 */
export const selectPlaylistsHolding = (
  db: LibraryDatabase,
  trackIds: readonly number[] | null,
): number[] =>
  db
    .selectDistinct({ id: playlistItems.playlistId })
    .from(playlistItems)
    .where(
      and(
        eq(playlistItems.deleted, false),
        trackIds === null
          ? sql`${playlistItems.trackId} IS NOT NULL`
          : among(playlistItems.trackId, trackIds),
      ),
    )
    .all()
    .map((row) => row.id);

/**
 * The live entries of the playlists [playlistIds] as the Playlists section counts them (Core's
 * `playlistHealthEntry`): each one's playlist, its Library track or stored song, in each
 * playlist's order. Removed entries and deleted playlists are left out. [marked]: only the
 * entries that may carry the mark that their video is gone.
 */
export const selectPlaylistHealthRows = (
  db: LibraryDatabase,
  playlistIds: readonly number[],
  { marked = false }: { readonly marked?: boolean } = {},
) =>
  db
    .select({
      id: playlistItems.id,
      syncId: playlistItems.syncId,
      playlistId: playlistItems.playlistId,
      playlistName: playlists.name,
      trackId: playlistItems.trackId,
      ytSong: playlistItems.ytSong,
      title: tracks.title,
      artist: tracks.artistCredit,
      durationMs: tracks.durationMs,
    })
    .from(playlistItems)
    .innerJoin(playlists, eq(playlistItems.playlistId, playlists.id))
    .leftJoin(tracks, eq(playlistItems.trackId, tracks.id))
    .where(
      and(
        among(playlistItems.playlistId, playlistIds),
        liveEntry,
        sql`${playlistItems.removedAt} IS NULL`,
        marked ? sql`instr(${playlistItems.ytSong}, '"videoGone"') > 0` : undefined,
      ),
    )
    .orderBy(asc(playlistItems.playlistId), asc(playlistItems.orderKey), asc(playlistItems.syncId))
    .all();

/** A playlist entry as the section holds it, with what its lists and buttons need. */
export interface PlaylistHealthFile extends PlaylistHealthItem {
  readonly syncId: string;
  readonly playlistName: string;
  /** Its stored song as read, which Find's write checks it still holds. */
  readonly ytSong: string | null;
}

/** One playlist counted: its entries and what the lists show of them. */
export interface PlaylistHealthPart {
  readonly playlistId: number;
  readonly items: readonly PlaylistHealthFile[];
  readonly byId: ReadonlyMap<number, PlaylistHealthFile>;
  readonly health: PlaylistHealth;
  /** Its Only Play Online row; empty when all its songs are in the Library. */
  readonly onlineOnly: readonly OnlineOnlyPlaylist[];
}

/** [items], all of [playlistId]'s entries, counted. */
export const playlistHealthPart = (
  playlistId: number,
  items: readonly PlaylistHealthFile[],
): PlaylistHealthPart => {
  const health = playlistHealth(items);
  return {
    playlistId,
    items,
    byId: new Map(items.map((item) => [item.id, item])),
    health,
    onlineOnly: onlineOnlyPlaylists(items, health.ids.onlineOnly),
  };
};

/**
 * [rows] (`selectPlaylistHealthRows`) counted by playlist, a step per entry, as each one's
 * stored song is decoded. A playlist with no entry to count has no part.
 */
export function* playlistHealthSteps(
  rows: ReturnType<typeof selectPlaylistHealthRows>,
): Generator<void, PlaylistHealthPart[]> {
  const parts: PlaylistHealthPart[] = [];
  let items: PlaylistHealthFile[] = [];
  for (const [index, row] of rows.entries()) {
    const item = playlistHealthEntry(row);
    if (item !== null)
      items.push({
        ...item,
        syncId: row.syncId,
        playlistName: row.playlistName,
        ytSong: row.ytSong,
      });
    if (rows[index + 1]?.playlistId !== row.playlistId) {
      if (items.length > 0) parts.push(playlistHealthPart(row.playlistId, items));
      items = [];
    }
    yield;
  }
  return parts;
}

/** What a write changed: how many entries, and their playlists. */
export interface PlaylistHealthWritten {
  readonly changed: number;
  readonly playlistIds: readonly number[];
}

/** [writes]' entries rewritten where they still hold what was read (`rewriteEntries`). */
const rewrite = (
  db: LibraryDatabase,
  writes: readonly {
    readonly itemId: number;
    readonly from: string;
    readonly ytSong: string;
    readonly takes?: YtAlbumSong;
  }[],
  now: number,
): PlaylistHealthWritten => {
  const { swapped, playlistIds } = rewriteEntries(
    db,
    writes.map((write) => ({ ...write, takes: write.takes ?? null })),
    now,
  );
  return { changed: swapped, playlistIds };
};

/** The live entries of live playlists holding the YT Music video [videoId], with their stored song. */
const entriesHolding = (db: LibraryDatabase, videoId: string) =>
  db
    .select({ itemId: playlistItems.id, ytSong: sql<string>`${playlistItems.ytSong}` })
    .from(playlistItems)
    .innerJoin(playlists, eq(playlistItems.playlistId, playlists.id))
    .where(
      and(
        liveEntry,
        sql`${playlistItems.ytSong} IS NOT NULL`,
        sql`${schema.videoIdIn(playlistItems.ytSong)} = ${videoId}`,
      ),
    )
    .all();

/**
 * YouTube answered that [videoId] is gone (while playing or downloading it): every live entry
 * holding it is marked so at [now] (Core's `markVideoGone`), and shows under Unavailable.
 */
export const markEntriesVideoGone = (
  db: LibraryDatabase,
  videoId: string,
  now: number,
): PlaylistHealthWritten =>
  rewrite(
    db,
    entriesHolding(db, videoId).flatMap(({ itemId, ytSong }) => {
      const marked = markVideoGone(ytSong, now);
      return marked === null ? [] : [{ itemId, from: ytSong, ytSong: marked }];
    }),
    now,
  );

/** [videoId] played after all: the entries holding it lose the mark that it's gone. */
export const unmarkEntriesVideoGone = (
  db: LibraryDatabase,
  videoId: string,
  now: number,
): PlaylistHealthWritten =>
  rewrite(
    db,
    entriesHolding(db, videoId).flatMap(({ itemId, ytSong }) => {
      const unmarked = unmarkVideoGone(ytSong);
      return unmarked === null ? [] : [{ itemId, from: ytSong, ytSong: unmarked }];
    }),
    now,
  );

/**
 * Search Again on the entries [itemIds] an import couldn't find: each becomes unsearched again,
 * as its source listed it (Core's `searchAgainSong`), for the background fill to search.
 */
export const searchEntriesAgain = (
  db: LibraryDatabase,
  itemIds: readonly number[],
  now: number,
): PlaylistHealthWritten => {
  if (itemIds.length === 0) return { changed: 0, playlistIds: [] };
  const rows = db
    .select({ itemId: playlistItems.id, ytSong: sql<string>`${playlistItems.ytSong}` })
    .from(playlistItems)
    .where(
      and(
        inArray(playlistItems.id, [...itemIds]),
        eq(playlistItems.deleted, false),
        sql`${playlistItems.ytSong} IS NOT NULL`,
      ),
    )
    .all();
  return rewrite(
    db,
    rows.flatMap(({ itemId, ytSong }) => {
      const again = searchAgainSong(ytSong);
      return again === null ? [] : [{ itemId, from: ytSong, ytSong: again }];
    }),
    now,
  );
};

/**
 * Find found [song], another version of the recording the entry [itemId] held, whose video is
 * gone ([from], its stored song when read): the entry holds it in its place from now on, which
 * drops the mark. Where its playlist holds that song already, the entry is removed instead: a
 * playlist never holds a song twice. Nothing changes when the entry changed
 * since it was read.
 */
export const replaceGoneEntry = (
  db: LibraryDatabase,
  itemId: number,
  from: string,
  song: YtAlbumSong,
  now: number,
): PlaylistHealthWritten => {
  const entry = db
    .select({ playlistId: playlistItems.playlistId })
    .from(playlistItems)
    .where(
      and(
        eq(playlistItems.id, itemId),
        eq(playlistItems.deleted, false),
        eq(playlistItems.ytSong, from),
      ),
    )
    .get();
  if (entry === undefined) return { changed: 0, playlistIds: [] };
  const held = db
    .select({ id: playlistItems.id })
    .from(playlistItems)
    .where(
      and(
        eq(playlistItems.playlistId, entry.playlistId),
        eq(playlistItems.deleted, false),
        ne(playlistItems.id, itemId),
        sql`${schema.videoIdIn(playlistItems.ytSong)} = ${song.videoId}`,
      ),
    )
    .get();
  if (held === undefined) {
    // The entry's song is the one found: it streams its video from now on (#2475).
    const ytSong = writePlaylistEntrySong({ source: "stream", song });
    return rewrite(db, [{ itemId, from, ytSong, takes: song }], now);
  }
  return db.transaction((tx) => {
    tx.update(playlistItems)
      .set({ deleted: true, ...stamped(playlistItems, now) })
      .where(eq(playlistItems.id, itemId))
      .run();
    tx.update(playlists).set({ updatedAt: now }).where(eq(playlists.id, entry.playlistId)).run();
    return { changed: 1, playlistIds: [entry.playlistId] };
  });
};
