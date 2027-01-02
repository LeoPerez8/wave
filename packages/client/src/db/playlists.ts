/**
 * The playlist rows the playlist screen and Auto's playlists read, and the
 * edits to what a playlist holds. A playlist holds Library tracks and YT
 * Music songs the Library doesn't have (Core's `PlaylistSong`), side by side.
 * Kept free of Expo so the store tests run them against a real SQLite
 * (`testDatabase.ts`).
 */
import {
  checkPlaylistName,
  compareStrings,
  finishSteps,
  removalRestoreIndex,
  removedPlaylistSongs,
  placeEntries,
  planPlaylistSongs,
  playlistArtwork,
  playlistPresence,
  playlistSongKey,
  playlistEntryLinkSteps,
  playlistMosaic,
  readPlaylistEntrySong,
  recordingMatchTitle,
  sortKey,
  tryAgainSettles,
  unsearchedSettles,
  unsearchedTrackId,
  playlistOfContextId,
  recentWindowStart,
  writePlaylistEntrySong,
  type HeldPlaylistEntry,
  type HeldPlaylistTrack,
  type OrderedEntry,
  type PlaylistEntryLinks,
  type PlaylistItem,
  type PlaylistPlays,
  type PlaylistPresence,
  type PlaylistSong,
  type StoredPlaylistSong,
  type StreamedPlaylistEntry,
  type TryAgainAnswered,
  type UnsearchedSong,
  type YtAlbumSong,
} from "@wave/core";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import type { PlaylistAddResult, PlaylistDetail, PlaylistRow } from "../types.ts";
import { decodedValues, readBatches, readDatabaseKey, readPart } from "./offThreadReads.ts";
import { chunks } from "./chunks.ts";
import type { LibraryDatabase, RowPage } from "./database.ts";
import {
  countAppend,
  countDecoded,
  countListRead,
  countPageRead,
  countSummarized,
} from "./playlistWork.ts";
import { keptPlaylistPlays } from "./keptPlayTotals.ts";
import { songsOfItems, songsTakeVideo } from "./playlistItemSongs.ts";
import { playlistEntriesKeyed, storedMatchTitle } from "./playlistMatchTitles.ts";
import { removedPlayIds } from "./playRemovals.ts";
import { playlistAllDownloaded, selectAllDownloadedPlaylists } from "./removeDownloads.ts";
import * as schema from "./schema.ts";
import { stamped, stillStamped } from "./sync.ts";
import { filePath, hasFile, inScope, songColumns, trackFields, type TrackScope } from "./tracks.ts";
import { uniqueVideosSteps, VIDEO_PAGE_ROWS, videoIdsOf, type VideoPage } from "./videoPages.ts";
import {
  ensurePlaylistTimelineBaseline,
  planPlaylistTimelineRecovery,
  recordPlaylistTimelineAction,
  recordPlaylistAppend,
  selectPlaylistTimelineVersion,
  snapshotPlaylistTimeline,
} from "./playlistTimeline.ts";

/** Playlist order: by order key, then by entry id for entries two phones gave one key (Core's `compareOrderKeys`). */
const IN_ORDER = [asc(schema.playlistItems.orderKey), asc(schema.playlistItems.syncId)] as const;

/** Entries the playlist holds: not removed (tombstones). */
const live = eq(schema.playlistItems.deleted, false);

/** A song a playlist stores in `yt_song`: a YT Music song it streams, an unsearched song, or an unavailable one. */
type StoredSong = StoredPlaylistSong;

/**
 * [playlistId]'s stored song [stored] (Core's `readPlaylistEntrySong`): a YT
 * Music song, an unsearched one or an unavailable one, counted as decoded.
 */
const decode = (playlistId: number, stored: string): StoredSong | null => {
  countDecoded(playlistId);
  return readPlaylistEntrySong(stored);
};

/**
 * A stored song as `decode` reads it, uncounted: a column decoder, so a replayed read decodes
 * each entry once, in steps, and ahead the next time it runs (#1452). Its caller counts.
 */
const readStoredSong = (stored: unknown): StoredSong | null =>
  readPlaylistEntrySong(stored as string);

/** A playlist's Library tracks in [scope] with their playlist item. */
const playlistTrackQuery = (
  db: LibraryDatabase,
  playlistId: number,
  itemIds: readonly number[] | undefined,
  scope: TrackScope,
  removed = false,
) => {
  const { playlistItems, tracks, artists, albums, artwork } = schema;
  // Without `albumless`: the upgrades a playlist's entries go through read them before the
  // column it comes from exists.
  const { albumless: _albumless, ...columns } = songColumns;
  return db
    .select({ ...columns, itemId: playlistItems.id })
    .from(playlistItems)
    .innerJoin(tracks, inScope(eq(playlistItems.trackId, tracks.id), scope))
    .innerJoin(artists, eq(tracks.artistId, artists.id))
    .innerJoin(albums, eq(tracks.albumId, albums.id))
    .leftJoin(artwork, eq(tracks.artworkHash, artwork.hash))
    .where(
      and(
        eq(playlistItems.playlistId, playlistId),
        eq(playlistItems.deleted, removed),
        itemIds === undefined
          ? undefined
          : sql`${playlistItems.id} IN (SELECT value FROM json_each(${JSON.stringify(itemIds)}))`,
      ),
    );
};

const playlistTracks = (...args: Parameters<typeof playlistTrackQuery>) =>
  playlistTrackQuery(...args).all();

const openingItem = (row: readonly unknown[]) => ({
  itemId: row[0] as number,
  addedAt: row[1] as number,
  addedBy: row[2] as string | null,
  stored: row[3] as string | null,
  trackId: row[4] as number | null,
});

const openingTrack = (row: readonly unknown[]) => ({
  itemId: row[22] as number,
  track: trackFields(row),
});

/** A Library track as a playlist lists it. */
export type PlaylistTrack = Omit<ReturnType<typeof playlistTracks>[number], "itemId">;

/**
 * One entry of a playlist, in its place (`itemId`; the same song may be in it
 * more than once): a Library track, a YT Music song streamed, or a song an
 * import couldn't find (unavailable).
 */
export type PlaylistEntry<T = PlaylistTrack> = PlaylistItem<YtAlbumSong, T> & {
  readonly itemId: number;
  readonly addedAt?: number;
  /** In a collaborative playlist, the account that added it (Core's `entryAdder` names it). */
  readonly addedBy?: string;
};

const removedSong = (
  playlistId: number,
  row: { readonly trackId: number | null; readonly ytSong: string | null },
): PlaylistSong | null =>
  row.trackId !== null
    ? { source: "library", trackId: row.trackId }
    : row.ytSong === null
      ? null
      : decode(playlistId, row.ytSong);

/** A stored song as decoded, and the entry's stamp when it was. */
interface DecodedSong {
  readonly changedAt: number;
  readonly song: StoredSong | null;
}

/**
 * Per database, the stored songs of the playlist last read whole, by entry:
 * read again (an import filling it, its page in sight), only entries added
 * or changed since are decoded. A streamed entry's song is written once,
 * when it's added, and an entry that changes is stamped (`changed_at`) or,
 * unstamped, first becomes a Library song (signing out), which drops it from
 * here. One playlist's at a time, the songs its page shows anyway.
 */
const decodedSongs = new WeakMap<
  object,
  { readonly playlistId: number; readonly songs: Map<number, DecodedSong> }
>();

/**
 * The stored songs of [playlistId]'s entries [streamed] (in [whole] reads,
 * every one it holds), decoded or, for a [whole] read, as decoded before.
 */
const streamedSongs = (
  db: LibraryDatabase,
  playlistId: number,
  streamed: readonly { readonly id: number; readonly changedAt: number }[],
  whole: boolean,
): Map<number, DecodedSong> => {
  const known = whole ? decodedSongs.get(readDatabaseKey(db)) : undefined;
  const before = known?.playlistId === playlistId ? known.songs : undefined;
  const songs = new Map<number, DecodedSong>();
  const missing: number[] = [];
  for (const { id, changedAt } of streamed) {
    const decoded = before?.get(id);
    if (decoded !== undefined && decoded.changedAt === changedAt) songs.set(id, decoded);
    else missing.push(id);
  }
  const { playlistItems } = schema;
  for (let i = 0; i < missing.length; i += LOOKUP_CHUNK) {
    const rows = db
      .select({
        id: playlistItems.id,
        changedAt: playlistItems.changedAt,
        song: sql`${playlistItems.ytSong}`.mapWith(readStoredSong),
      })
      .from(playlistItems)
      .where(
        and(
          sql`${playlistItems.id} IN ${jsonList(missing.slice(i, i + LOOKUP_CHUNK))}`,
          isNotNull(playlistItems.ytSong),
        ),
      )
      .all();
    countDecoded(playlistId, rows.length);
    for (const row of rows) songs.set(row.id, { changedAt: row.changedAt, song: row.song });
  }
  if (whole) decodedSongs.set(readDatabaseKey(db), { playlistId, songs });
  return songs;
};

/** Entry ids per lookup of their stored songs. */
const LOOKUP_CHUNK = 2_000;

/**
 * A playlist's entries in playlist order, [page] of them if given: its YT
 * Music entries, its unavailable entries and its Library tracks in [scope]
 * (Android Auto's: only what can play, the tracks with a file and no
 * unavailable entry). An entry whose stored song can't be read is left out.
 * Reading the whole playlist again decodes only the stored songs added or
 * changed since (`streamedSongs`).
 */
/** [playlistId]'s entries in [scope] in playlist order, before their songs are read. */
const entryItems = (db: LibraryDatabase, playlistId: number, scope: TrackScope) => {
  const { playlistItems } = schema;
  return db
    .select({
      id: playlistItems.id,
      addedAt: playlistItems.addedAt,
      addedBy: playlistItems.addedBy,
      changedAt: playlistItems.changedAt,
      streamed: sql<number>`${playlistItems.ytSong} IS NOT NULL`,
    })
    .from(playlistItems)
    .where(
      and(
        eq(playlistItems.playlistId, playlistId),
        live,
        scope === "files"
          ? or(
              and(isNull(playlistItems.trackId), sql`NOT ${storedUnavailable}`),
              inArray(
                playlistItems.trackId,
                db.select({ id: schema.tracks.id }).from(schema.tracks).where(hasFile),
              ),
            )
          : undefined,
      ),
    )
    .orderBy(...IN_ORDER);
};

/** A playlist entry as `entryItems` reads it. */
type EntryItem = Awaited<ReturnType<ReturnType<typeof entryItems>["all"]>>[number];

/**
 * Rows a step of the opening's working out takes: a row's work is a map lookup and an object,
 * less than a step's own cost (a generator's resume and a clock read), as with a sort's
 * comparisons (#1579). A few dozen still hold the thread well under a frame.
 */
const ROWS_PER_STEP = 32;

/** Says, row by row, when a step of `ROWS_PER_STEP` rows is done: `if (stepDone()) yield;`. */
const rowSteps = (): (() => boolean) => {
  let rows = 0;
  return () => ++rows % ROWS_PER_STEP === 0;
};

/**
 * [items] as a playlist lists them, `ROWS_PER_STEP` entries a step: a streamed one with its stored song
 * ([songOf]), a Library one with its track in [tracks]. An entry whose song can't be read, or
 * whose track isn't in the scope read, is left out.
 */
function* entriesSteps(
  items: readonly EntryItem[],
  songOf: (itemId: number) => StoredSong | null,
  tracks: ReadonlyMap<number, PlaylistTrack>,
): Generator<void, PlaylistEntry[]> {
  const entries: PlaylistEntry[] = [];
  const stepDone = rowSteps();
  for (const item of items) {
    if (stepDone()) yield;
    // Only a collaborative playlist's entries carry who added them.
    const adder = item.addedBy === null ? {} : { addedBy: item.addedBy };
    if (item.streamed) {
      const stored = songOf(item.id);
      if (stored !== null)
        entries.push({ itemId: item.id, addedAt: item.addedAt, ...adder, ...stored });
      continue;
    }
    const track = tracks.get(item.id);
    if (track !== undefined)
      entries.push({ itemId: item.id, addedAt: item.addedAt, ...adder, source: "library", track });
  }
  return entries;
}

export const selectPlaylistEntries = (
  db: LibraryDatabase,
  playlistId: number,
  page?: RowPage,
  scope: TrackScope = "library",
): PlaylistEntry[] => {
  const query = entryItems(db, playlistId, scope);
  const items =
    page === undefined ? query.all() : query.limit(page.limit).offset(page.offset).all();
  const songs = streamedSongs(
    db,
    playlistId,
    items.filter((item) => item.streamed),
    page === undefined,
  );
  if (items.length === 0) return [];
  // A page reads only its own tracks; the whole list, the playlist's.
  const tracks = new Map(
    playlistTracks(
      db,
      playlistId,
      page === undefined ? undefined : items.map((item) => item.id),
      scope,
    ).map(({ itemId, ...track }) => [itemId, track]),
  );
  return finishSteps(entriesSteps(items, (id) => songs.get(id)?.song ?? null, tracks));
};

/**
 * Every track's id and file path, for matching an imported playlist's
 * entries (Core's `libraryPathIndex`); missing songs have no file to match.
 */
export const selectTrackPaths = (db: LibraryDatabase) =>
  db.select({ id: schema.tracks.id, path: filePath }).from(schema.tracks).where(hasFile).all();

/** Rows per insert, well under SQLite's limit on bound values. */
const INSERT_CHUNK = 200;

/**
 * Inserts playlist entries [rows] (any number), in inserts of a size SQLite takes, each streamed
 * one with its match title (#1661). Returns the entries' ids.
 */
const insertPlaylistItems = (
  db: LibraryDatabase,
  rows: readonly (typeof schema.playlistItems.$inferInsert)[],
): number[] => {
  const itemIds: number[] = [];
  for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
    const inserted = db
      .insert(schema.playlistItems)
      .values(
        rows
          .slice(i, i + INSERT_CHUNK)
          .map((row) => ({ ...row, matchTitle: storedMatchTitle(row.ytSong ?? null) })),
      )
      .returning({ id: schema.playlistItems.id })
      .all();
    for (const { id } of inserted) itemIds.push(id);
  }
  return itemIds;
};

/**
 * A playlist's entries as their order sees them (`id`: the entry's sync id),
 * with their row id, in playlist order.
 */
const orderedEntries = (
  db: LibraryDatabase,
  playlistId: number,
): (OrderedEntry & { readonly itemId: number })[] => {
  const { playlistItems } = schema;
  return db
    .select({
      itemId: playlistItems.id,
      id: playlistItems.syncId,
      orderKey: playlistItems.orderKey,
    })
    .from(playlistItems)
    .where(and(eq(playlistItems.playlistId, playlistId), live))
    .orderBy(...IN_ORDER)
    .all();
};

/** Gives entries their new keys (`placeEntries`' `rekeyed`), stamping each. */
const rekey = (db: LibraryDatabase, rekeyed: readonly OrderedEntry[], now: number): void => {
  const { playlistItems } = schema;
  for (const entry of rekeyed) {
    db.update(playlistItems)
      .set({ orderKey: entry.orderKey, ...stamped(playlistItems, now) })
      .where(eq(playlistItems.syncId, entry.id))
      .run();
  }
};

/**
 * Inserts [songs] as entries of a playlist at [index] of its [entries], in
 * the order given, each with its order key (Core's `placeEntries`). Returns the entries' ids.
 */
const placeSongs = (
  db: LibraryDatabase,
  playlistId: number,
  entries: readonly OrderedEntry[],
  index: number,
  songs: readonly PlaylistSong[],
  now: number,
): number[] => {
  if (songs.length === 0) return [];
  const { keys, rekeyed } = placeEntries(entries, index, songs.length);
  rekey(db, rekeyed, now);
  return insertPlaylistItems(
    db,
    songs.map((song, i) => ({
      playlistId,
      trackId: song.source === "library" ? song.trackId : null,
      ytSong: song.source === "library" ? null : writePlaylistEntrySong(song),
      orderKey: keys[i] ?? "",
      addedAt: now,
      changedAt: now,
    })),
  );
};

/** A stored YT Music song's video id, read by SQLite through its index; null for one that isn't JSON. */
const storedVideoId = schema.videoIdIn(schema.playlistItems.ytSong);

/** Whether the entry is an unavailable song, as Core's `writePlaylistEntrySong` marks it. */
const storedUnavailable = sql`(CASE WHEN json_valid(${schema.playlistItems.ytSong})
  THEN json_type(${schema.playlistItems.ytSong}, '$.unavailable') END IS NOT NULL)`;

/** A stored unavailable song's title, read by SQLite; null for any other entry. */
const storedUnavailableTitle = sql`CASE WHEN ${storedUnavailable}
  THEN json_extract(${schema.playlistItems.ytSong}, '$.title') END`;

/** Whether the entry is an unsearched song, as Core's `writePlaylistEntrySong` marks it. */
const storedUnsearched = schema.unsearchedSongIn(schema.playlistItems.ytSong);

/** A stored unsearched song's title, read by SQLite through its index; null for any other entry. */
const storedUnsearchedTitle = schema.unsearchedTitleIn(schema.playlistItems.ytSong);

/** [values] as one bound value that SQLite reads back as a list: `x IN ${jsonList(values)}`. */
const jsonList = (values: readonly (string | number)[]) =>
  sql`(SELECT value FROM json_each(${JSON.stringify(values)}))`;

/**
 * What a playlist holds of [songs], as Core's `planPlaylistSongs` compares
 * them: its Library tracks among them, its YT Music songs with their video
 * ids, and its unavailable songs with their titles. SQLite finds the candidates, so only the stored songs a batch
 * could repeat are decoded, not the whole playlist; decoding them checks each
 * is readable, as the playlist's list reads it.
 */
const heldAmong = (
  db: LibraryDatabase,
  playlistId: number,
  songs: readonly PlaylistSong[],
): PlaylistSong[] => heldEntriesAmong(db, playlistId, songs).map(({ song }) => song);

/** `heldAmong`, each song with its entry. */
const heldEntriesAmong = (
  db: LibraryDatabase,
  playlistId: number,
  songs: readonly PlaylistSong[],
): HeldPlaylistEntry[] => {
  const { playlistItems } = schema;
  const entry = {
    itemId: playlistItems.id,
    id: playlistItems.syncId,
    addedAt: playlistItems.addedAt,
  };
  const trackIds: number[] = [];
  const videoIds: string[] = [];
  const unavailableTitles: string[] = [];
  const unsearchedTitles: string[] = [];
  for (const song of songs) {
    if (song.source === "library") trackIds.push(song.trackId);
    else if (song.source === "stream") videoIds.push(song.song.videoId);
    else if (song.source === "unsearched") unsearchedTitles.push(song.song.title);
    else unavailableTitles.push(song.song.title);
  }
  const inPlaylist = and(eq(playlistItems.playlistId, playlistId), live);
  const held: HeldPlaylistEntry[] = [];
  if (trackIds.length > 0) {
    const rows = db
      .select({ ...entry, trackId: sql<number>`${playlistItems.trackId}` })
      .from(playlistItems)
      .where(and(inPlaylist, sql`${playlistItems.trackId} IN ${jsonList(trackIds)}`))
      .all();
    for (const { trackId, ...row } of rows)
      held.push({ ...row, playlistId, song: { source: "library", trackId } });
  }
  for (const [stored, values] of [
    [storedVideoId, videoIds],
    [storedUnavailableTitle, unavailableTitles],
    [storedUnsearchedTitle, unsearchedTitles],
  ] as const) {
    if (values.length === 0) continue;
    const rows = db
      .select({ ...entry, ytSong: sql<string>`${playlistItems.ytSong}` })
      .from(playlistItems)
      .where(
        and(inPlaylist, isNotNull(playlistItems.ytSong), sql`${stored} IN ${jsonList(values)}`),
      )
      .all();
    for (const { ytSong, ...row } of rows) {
      const song = decode(playlistId, ytSong);
      if (song !== null) held.push({ ...row, playlistId, song });
    }
  }
  return held;
};

/** A playlist's last entry in playlist order, which an append goes after; null when it's empty. */
const lastEntry = (db: LibraryDatabase, playlistId: number): OrderedEntry | null => {
  const { playlistItems } = schema;
  return (
    db
      .select({ id: playlistItems.syncId, orderKey: playlistItems.orderKey })
      .from(playlistItems)
      .where(and(eq(playlistItems.playlistId, playlistId), live))
      .orderBy(desc(playlistItems.orderKey), desc(playlistItems.syncId))
      .limit(1)
      .get() ?? null
  );
};

/**
 * Appends [songs] to a playlist, Library tracks and YT Music songs alike,
 * except those it already holds (Core's `planPlaylistSongs`); returns how many
 * went in, as which entries, and how many were skipped. Run it inside the caller's transaction.
 */
export const appendPlaylistSongs = (
  db: LibraryDatabase,
  playlistId: number,
  songs: readonly PlaylistSong[],
  now: number,
): Pick<PlaylistAddResult, "added" | "alreadyIn" | "itemIds"> => {
  countAppend(playlistId);
  if (songs.length === 0) return { added: 0, alreadyIn: 0, itemIds: [] };
  const plan = planPlaylistSongs(heldAmong(db, playlistId, songs), songs);
  // At the end, the new keys only depend on the last entry's (Core's `placeEntries`).
  const last = lastEntry(db, playlistId);
  const entries = last === null ? [] : [last];
  const itemIds = placeSongs(db, playlistId, entries, entries.length, plan.add, now);
  return { added: plan.add.length, alreadyIn: plan.alreadyIn, itemIds };
};

/**
 * Removes the entries [itemIds] of a playlist (all of them if not given), leaving tombstones the
 * Timeline doesn't list. Returns those that went, as Undo finds them.
 */
const tombstoneEntries = (
  db: LibraryDatabase,
  playlistId: number,
  itemIds: readonly number[] | undefined,
  now: number,
): PlaylistRemoval["entries"] => {
  const { playlistItems } = schema;
  return db
    .update(playlistItems)
    .set({ deleted: true, ...stamped(playlistItems, now) })
    .where(
      and(
        eq(playlistItems.playlistId, playlistId),
        live,
        itemIds === undefined ? undefined : sql`${playlistItems.id} IN ${jsonList(itemIds)}`,
      ),
    )
    .returning({ itemId: playlistItems.id, changedAt: playlistItems.changedAt })
    .all();
};

/**
 * Undo of an add: the entries [itemIds] it made (`PlaylistAddResult`) leave the playlist, for
 * every member of a collaborative one, and skip Timeline. One removed since stays as it is.
 */
export const undoPlaylistAdd = (
  db: LibraryDatabase,
  playlistId: number,
  itemIds: readonly number[],
  now: number,
): void =>
  db.transaction((tx) => {
    const { playlists } = schema;
    if (tombstoneEntries(tx, playlistId, itemIds, now).length > 0)
      tx.update(playlists).set({ updatedAt: now }).where(eq(playlists.id, playlistId)).run();
  });

/**
 * Makes a playlist hold exactly [songs], in that order (an import's
 * Replace): the same playlist, so its name and place stay. The entries it
 * held are removed (tombstones). Returns what Undo needs.
 */
export const replacePlaylistSongs = (
  db: LibraryDatabase,
  playlistId: number,
  songs: readonly PlaylistSong[],
  now: number,
): PlaylistReplacement =>
  db.transaction((tx) => {
    const { playlists } = schema;
    const before = snapshotPlaylistTimeline(tx, playlistId);
    const entries = tombstoneEntries(tx, playlistId, undefined, now);
    const added = placeSongs(tx, playlistId, [], 0, songs, now);
    tx.update(playlists).set({ updatedAt: now }).where(eq(playlists.id, playlistId)).run();
    recordPlaylistTimelineAction(tx, playlistId, now, before);
    return { playlistId, entries, added };
  });

/** What a replace did, kept only for its toast's lifetime. */
export interface PlaylistReplacement {
  readonly playlistId: number;
  /** The entries it took out, as it left them. */
  readonly entries: PlaylistRemoval["entries"];
  /** The entries it put in, with those its import added later. */
  readonly added: readonly number[];
}

/**
 * Undo of [replacements], made in that order: the new entries leave without recording removals.
 * The original entries come back at their place and date, but for one changed
 * since. What was added since stays, moved to the end.
 */
export const undoPlaylistReplacements = (
  db: LibraryDatabase,
  replacements: readonly PlaylistReplacement[],
  now: number,
): void =>
  db.transaction((tx) => {
    const { playlists } = schema;
    // The last first: two files of one name replaced the same playlist twice.
    for (const { playlistId, entries, added } of [...replacements].reverse()) {
      const kept = tx
        .select({ id: playlists.id })
        .from(playlists)
        .where(and(eq(playlists.id, playlistId), eq(playlists.deleted, false)))
        .get();
      if (kept === undefined) continue;
      const before = snapshotPlaylistTimeline(tx, playlistId);
      tombstoneEntries(tx, playlistId, added, now);
      const since = orderedEntries(tx, playlistId).map(({ itemId }) => itemId);
      restorePlaylistItems(tx, { playlistId, retainedItemIds: [], entries }, now, false);
      movePlaylistItems(tx, playlistId, since, null, now, false);
      recordPlaylistTimelineAction(tx, playlistId, now, before, "recover");
    }
  });

/**
 * Removes the given entries from a playlist in one go (each entry on its own,
 * so another copy of the same song stays), leaving tombstones; ids from other
 * playlists are ignored.
 */
/** An operation's exact tombstones, kept only for its action toast's lifetime. */
export interface PlaylistRemoval {
  readonly playlistId: number;
  /** Entries left in place: existing repeats must remain distinguishable from later additions. */
  readonly retainedItemIds: readonly number[];
  readonly entries: readonly { readonly itemId: number; readonly changedAt: number }[];
}

export const removePlaylistItems = (
  db: LibraryDatabase,
  playlistId: number,
  itemIds: readonly number[],
  now: number,
): PlaylistRemoval =>
  db.transaction((tx) => {
    const { playlists, playlistItems } = schema;
    const before = snapshotPlaylistTimeline(tx, playlistId);
    const entries: { itemId: number; changedAt: number }[] = [];
    for (let i = 0; i < itemIds.length; i += INSERT_CHUNK) {
      entries.push(
        ...tx
          .update(playlistItems)
          .set({ deleted: true, removedAt: now, ...stamped(playlistItems, now) })
          .where(
            and(
              eq(playlistItems.playlistId, playlistId),
              live,
              inArray(playlistItems.id, itemIds.slice(i, i + INSERT_CHUNK)),
            ),
          )
          .returning({ itemId: playlistItems.id, changedAt: playlistItems.changedAt })
          .all(),
      );
    }
    if (entries.length > 0)
      tx.update(playlists).set({ updatedAt: now }).where(eq(playlists.id, playlistId)).run();
    if (entries.length > 0) recordPlaylistTimelineAction(tx, playlistId, now, before, "remove");
    const retainedItemIds = tx
      .select({ id: playlistItems.id })
      .from(playlistItems)
      .where(and(eq(playlistItems.playlistId, playlistId), live))
      .all()
      .map((row) => row.id);
    return { playlistId, entries, retainedItemIds };
  });

/** Restores only this operation's still-unchanged tombstones, at their retained order keys. */
export const restorePlaylistItems = (
  db: LibraryDatabase,
  removal: PlaylistRemoval,
  now: number,
  recordTimeline = true,
): void => {
  db.transaction((tx) => {
    const { playlistItems } = schema;
    const { playlistId } = removal;
    const playlist = tx
      .select({ id: schema.playlists.id })
      .from(schema.playlists)
      .where(and(eq(schema.playlists.id, playlistId), eq(schema.playlists.deleted, false)))
      .get();
    if (playlist === undefined) return;
    const before = recordTimeline ? snapshotPlaylistTimeline(tx, playlistId) : null;
    const retained = new Set(removal.retainedItemIds);
    const held: PlaylistSong[] = selectPlaylistEntries(tx, playlistId)
      .filter((entry) => !retained.has(entry.itemId))
      .map((entry) =>
        entry.source === "library" ? { source: "library", trackId: entry.track.id } : entry,
      );
    // The restore's time is the change's own: what lets it win over the removal (Core's merge).
    const stampedNow = stamped(playlistItems, now);
    const restoreStamp = { ...stampedNow, restoredAt: stampedNow.changedAt };
    let restored = 0;
    const blocked = new Set(held.map(playlistSongKey));
    const byStamp = new Map<number, number[]>();
    for (const { itemId, changedAt } of removal.entries) {
      const ids = byStamp.get(changedAt) ?? [];
      ids.push(itemId);
      byStamp.set(changedAt, ids);
    }
    for (const [changedAt, ids] of byStamp) {
      for (const batch of chunks(ids, INSERT_CHUNK)) {
        const rows = tx
          .select()
          .from(playlistItems)
          .where(
            and(
              inArray(playlistItems.id, batch),
              eq(playlistItems.playlistId, playlistId),
              eq(playlistItems.deleted, true),
              stillStamped(playlistItems, changedAt),
            ),
          )
          .all();
        const valid = rows.flatMap((row) => {
          const song = removedSong(playlistId, row);
          return song === null || blocked.has(playlistSongKey(song)) ? [] : [row.id];
        });
        if (valid.length === 0) continue;
        tx.update(playlistItems)
          .set({ deleted: false, removedAt: null, ...restoreStamp })
          .where(inArray(playlistItems.id, valid))
          .run();
        restored += valid.length;
      }
    }
    // A streamed entry may have downloaded while the toast was showing.
    linkPlaylistEntries(tx, now);
    tx.update(schema.playlists)
      .set({ updatedAt: now })
      .where(eq(schema.playlists.id, playlistId))
      .run();
    if (before !== null && restored > 0)
      recordPlaylistTimelineAction(tx, playlistId, now, before, "recover");
  });
};

/**
 * Moves an entry to [toIndex] (0-based, clamped) in its playlist: only its
 * order key changes (Core's `placeEntries`), and those of entries two phones
 * gave one key when it lands between them.
 */
export const movePlaylistItem = (
  db: LibraryDatabase,
  playlistId: number,
  itemId: number,
  toIndex: number,
  now: number,
): void =>
  db.transaction((tx) => {
    const { playlists, playlistItems } = schema;
    const entries = orderedEntries(tx, playlistId);
    if (!entries.some((entry) => entry.itemId === itemId)) return;
    const before = snapshotPlaylistTimeline(tx, playlistId);
    const others = entries.filter((entry) => entry.itemId !== itemId);
    const { keys, rekeyed } = placeEntries(others, toIndex, 1);
    rekey(tx, rekeyed, now);
    tx.update(playlistItems)
      .set({ orderKey: keys[0] ?? "", ...stamped(playlistItems, now) })
      .where(eq(playlistItems.id, itemId))
      .run();
    tx.update(playlists).set({ updatedAt: now }).where(eq(playlists.id, playlistId)).run();
    recordPlaylistTimelineAction(tx, playlistId, now, before, "move");
  });

/**
 * Moves entries [itemIds] together, in the playlist order they had, before
 * entry [beforeItemId] (after the last entry when it is null or one of
 * them): a drag of several rows. Only their order keys change, as
 * `movePlaylistItem`'s do.
 */
export const movePlaylistItems = (
  db: LibraryDatabase,
  playlistId: number,
  itemIds: readonly number[],
  beforeItemId: number | null,
  now: number,
  recordTimeline = true,
): void =>
  db.transaction((tx) => {
    const { playlists, playlistItems } = schema;
    const named = new Set(itemIds);
    const entries = orderedEntries(tx, playlistId);
    const moved = entries.filter((entry) => named.has(entry.itemId));
    if (moved.length === 0) return;
    const before = recordTimeline ? snapshotPlaylistTimeline(tx, playlistId) : null;
    const others = entries.filter((entry) => !named.has(entry.itemId));
    const at = others.findIndex((entry) => entry.itemId === beforeItemId);
    const { keys, rekeyed } = placeEntries(others, at === -1 ? others.length : at, moved.length);
    rekey(tx, rekeyed, now);
    moved.forEach((entry, i) =>
      tx
        .update(playlistItems)
        .set({ orderKey: keys[i] ?? "", ...stamped(playlistItems, now) })
        .where(eq(playlistItems.id, entry.itemId))
        .run(),
    );
    tx.update(playlists).set({ updatedAt: now }).where(eq(playlists.id, playlistId)).run();
    if (before !== null) recordPlaylistTimelineAction(tx, playlistId, now, before, "move");
  });

/** Track ids per query, well under SQLite's limit on bound values. */
const LINK_CHUNK = 500;

/** The Library's row in `playlist_revisions` (no playlist has id 0). */
const LIBRARY_REVISION = 0;

/**
 * The row of `playlist_revisions` that keeps the entries' revision
 * (`selectPlaylistEntriesRevision`) the last whole-Library link left: no
 * playlist has id -1, and no trigger writes it.
 */
const LINKED_REVISION = -1;

/**
 * The row that keeps the release of Wave (`releaseNumber`) whose link last marked every playlist
 * ([LINKED_PLAYLIST]). Each release's first link reads everything: the release may match songs
 * another way, and one from before these marks may have run since (a rollback) and saved songs
 * without noting them.
 */
const LINKED_RELEASE = -2;

/**
 * The row that counts the saves noted ([UNLINKED_SONG]). It only rises, so no two saves share a
 * number, whatever links forget in between.
 */
const NOTED_SAVES = -3;

/** Row `LINKED_PLAYLIST - id`: the revision the last link left playlist `id` at. */
const LINKED_PLAYLIST = -10;

/**
 * Row `UNLINKED_SONG - id`: a song saved without linking entries to it (a scan's, a tag edit's, a
 * download's before its link, a file taken over), holding its last such save's number
 * ([NOTED_SAVES]) and gone once a link has seen it. So a scan cut short leaves its songs to the
 * next link. Below any playlist's row.
 */
const UNLINKED_SONG = -(2 ** 40);

/** Past this many unlinked songs a link reads everything: a folder's first scan, a big copy. */
const MOST_UNLINKED = 500;

/**
 * A number that rises whenever any playlist's entries are written (here,
 * by a sync, by an import, by a link), from `playlist_revisions`: a scan
 * reads it to tell whether entries came that a link hasn't seen.
 */
export const selectPlaylistEntriesRevision = (db: LibraryDatabase): number =>
  db
    .select({ sum: sql<number>`coalesce(sum(${schema.playlistRevisions.revision}), 0)` })
    .from(schema.playlistRevisions)
    .where(gt(schema.playlistRevisions.playlistId, LIBRARY_REVISION))
    .get()?.sum ?? 0;

/**
 * The playlists with an entry of one of the Library files [trackIds], or of its song: those a
 * change to the files can show differently.
 */
export const selectPlaylistsWithTracks = (
  db: LibraryDatabase,
  trackIds: readonly number[],
): number[] => {
  const ids = sql`(SELECT value FROM json_each(${JSON.stringify(trackIds)}))`;
  return db
    .all<{ id: number }>(
      sql`SELECT playlist_id AS id FROM playlist_items WHERE track_id IN ${ids}
        UNION SELECT playlist_id FROM playlist_items
        WHERE song_id IN (SELECT song_id FROM song_files WHERE track_id IN ${ids})`,
    )
    .map((row) => row.id);
};

/** Each playlist's own revision (`selectPlaylistEntriesRevision` sums them), by playlist id. */
export const selectPlaylistRevisions = (db: LibraryDatabase): ReadonlyMap<number, number> =>
  new Map(
    db
      .select()
      .from(schema.playlistRevisions)
      .where(gt(schema.playlistRevisions.playlistId, LIBRARY_REVISION))
      .all()
      .map(({ playlistId, revision }) => [playlistId, revision]),
  );

/**
 * The entries' revision now and the one the last scan's link left
 * (`markPlaylistsLinked`; null when none has on this Library, or a song saved
 * since waits for one, `noteUnlinkedSongs`): a scan that changed no song links
 * only when they differ (Core's `scanEnd`).
 */
export const selectPlaylistLinkRevisions = (
  db: LibraryDatabase,
): { readonly entries: number; readonly linked: number | null } => ({
  entries: selectPlaylistEntriesRevision(db),
  linked:
    db.get<{ revision: number }>(sql`
      SELECT revision FROM playlist_revisions WHERE playlist_id = ${LINKED_REVISION}
        AND NOT EXISTS (
          SELECT 1 FROM playlist_revisions WHERE playlist_id < ${sql.raw(String(UNLINKED_SONG))})`)
      ?.revision ?? null,
});

/** A song saved without linking entries to it, and its last such save's number ([UNLINKED_SONG]). */
interface UnlinkedSong {
  readonly id: number;
  readonly save: number;
}

/** The songs saved without linking entries to them that no link has seen; only [trackIds] if given. */
export const selectUnlinkedSongs = (
  db: LibraryDatabase,
  trackIds?: readonly number[],
): readonly UnlinkedSong[] =>
  db.all<UnlinkedSong>(sql`
    SELECT ${sql.raw(String(UNLINKED_SONG))} - playlist_id AS id, revision AS save
    FROM playlist_revisions
    WHERE ${
      trackIds === undefined
        ? sql`playlist_id < ${sql.raw(String(UNLINKED_SONG))}`
        : sql`playlist_id IN (SELECT ${sql.raw(String(UNLINKED_SONG))} - value
            FROM json_each(${JSON.stringify(trackIds)}))`
    }`);

/**
 * Notes that [trackIds] were saved without linking entries to them, in the save's transaction.
 * Every write of what a link reads of a song with a file (its title, artist credit, length or
 * file) links, as `saveBatch` can, or calls this. Nothing to note until a link has started
 * (`notePlaylistLinkStart`): the first one reads everything.
 */
export const noteUnlinkedSongs = (db: LibraryDatabase, trackIds: readonly number[]): void => {
  if (trackIds.length === 0) return;
  const save = db.get<{ save: number }>(sql`
    INSERT INTO playlist_revisions (playlist_id, revision)
    SELECT ${NOTED_SAVES}, 1
    WHERE EXISTS (SELECT 1 FROM playlist_revisions WHERE playlist_id = ${LINKED_RELEASE})
    ON CONFLICT (playlist_id) DO UPDATE SET revision = revision + 1
    RETURNING revision AS save`)?.save;
  if (save === undefined) return;
  db.run(sql`
    INSERT INTO playlist_revisions (playlist_id, revision)
    SELECT ${sql.raw(String(UNLINKED_SONG))} - value, ${save}
    FROM json_each(${JSON.stringify(trackIds)}) WHERE true
    ON CONFLICT (playlist_id) DO UPDATE SET revision = excluded.revision`);
};

/**
 * Has saves noted from now on (`noteUnlinkedSongs`), before a link reads: one that lands while
 * the very first link reads waits for the next. Until that link is done, [LINKED_RELEASE] holds
 * -1, no release's number, so it still reads everything.
 */
export const notePlaylistLinkStart = (db: LibraryDatabase): void => {
  db.insert(schema.playlistRevisions)
    .values({ playlistId: LINKED_RELEASE, revision: -1 })
    .onConflictDoNothing()
    .run();
};

/** Forgets the songs a link has seen ([songs]), but for those saved again since it read them. */
export const forgetUnlinkedSongs = (db: LibraryDatabase, songs: readonly UnlinkedSong[]): void => {
  if (songs.length === 0) return;
  db.run(sql`
    DELETE FROM playlist_revisions WHERE (playlist_id, revision) IN (
      SELECT ${sql.raw(String(UNLINKED_SONG))} - json_extract(value, '$[0]'), json_extract(value, '$[1]')
      FROM json_each(${JSON.stringify(songs.map(({ id, save }) => [id, save]))}))`);
};

/** What a link has to look at, and what it marks once done (`selectPlaylistLinkScope`). */
export interface PlaylistLinkScope {
  /** The songs no link has seen yet. */
  readonly unlinked: readonly UnlinkedSong[];
  /** The playlists whose entries changed since the last link; null to link everything. */
  readonly playlistIds: readonly number[] | null;
}

/** A release's version as a number, each of its parts below 10,000: `3.17.0-ti` is 300170000. */
const releaseNumber = (release: string): number =>
  (release.match(/\d+/g) ?? []).reduce((number, part) => number * 10_000 + Number(part), 0);

/**
 * What changed since the last link: an entry in no changed playlist and with no newly saved song's
 * title was left alone by it, and would be again. Everything when no link of this [release] of
 * Wave has marked this Library ([LINKED_RELEASE]; null, a release that isn't known, never has),
 * when titles aren't all kept yet, or when many songs are new.
 */
export const selectPlaylistLinkScope = (
  db: LibraryDatabase,
  release: string | null,
): PlaylistLinkScope => {
  const { tracks } = schema;
  const unlinked = selectUnlinkedSongs(db);
  const linkedRelease = db.get<{ revision: number }>(
    sql`SELECT revision FROM playlist_revisions WHERE playlist_id = ${LINKED_RELEASE}`,
  )?.revision;
  if (
    release === null ||
    linkedRelease !== releaseNumber(release) ||
    unlinked.length > MOST_UNLINKED ||
    !playlistEntriesKeyed(db) ||
    db.select({ id: tracks.id }).from(tracks).where(isNull(tracks.matchTitle)).limit(1).get() !==
      undefined
  )
    return { unlinked, playlistIds: null };
  const moved = db.all<{ id: number }>(sql`
    SELECT now.playlist_id AS id FROM playlist_revisions AS now
    LEFT JOIN playlist_revisions AS linked
      ON linked.playlist_id = ${sql.raw(String(LINKED_PLAYLIST))} - now.playlist_id
    WHERE now.playlist_id > ${LIBRARY_REVISION} AND linked.revision IS NOT now.revision`);
  return { unlinked, playlistIds: moved.map(({ id }) => id) };
};

/**
 * Keeps what a link of this [release] left: each playlist's revision, their sum, and no more of
 * the songs it saw ([seen]). Run it in the link's transaction, after its writes.
 */
export const markPlaylistsLinked = (
  db: LibraryDatabase,
  seen: readonly UnlinkedSong[],
  release: string | null,
): void => {
  forgetUnlinkedSongs(db, seen);
  db.run(sql`
    INSERT INTO playlist_revisions (playlist_id, revision)
    SELECT ${sql.raw(String(LINKED_PLAYLIST))} - playlist_id, revision
    FROM playlist_revisions WHERE playlist_id > ${LIBRARY_REVISION}
    ON CONFLICT (playlist_id) DO UPDATE SET revision = excluded.revision
      WHERE revision <> excluded.revision`);
  for (const [playlistId, revision] of [
    [LINKED_REVISION, selectPlaylistEntriesRevision(db)],
    [LINKED_RELEASE, releaseNumber(release ?? "")],
  ] as const)
    db.insert(schema.playlistRevisions)
      .values({ playlistId, revision })
      .onConflictDoUpdate({ target: schema.playlistRevisions.playlistId, set: { revision } })
      .run();
};

/**
 * Whether any of the Library songs [trackIds] is in a playlist (an entry not
 * removed, in a playlist not deleted): the Delete confirmation then says
 * they stay there (Core's `confirmSongDeletion`).
 */
export const selectInPlaylists = (db: LibraryDatabase, trackIds: readonly number[]): boolean => {
  const { playlists, playlistItems } = schema;
  return chunks(trackIds).some(
    (some) =>
      db
        .select({ id: playlistItems.id })
        .from(playlistItems)
        .innerJoin(playlists, eq(playlists.id, playlistItems.playlistId))
        .where(and(inArray(playlistItems.trackId, some), live, eq(playlists.deleted, false)))
        .limit(1)
        .get() !== undefined,
  );
};

/**
 * What linking playlists' YT Music entries reads (`readPlaylistLinks`): the
 * entries as stored, the Library songs with a file, and the tracks the
 * entries' playlists hold. Plain rows, so the read can leave the JS thread.
 */
export interface PlaylistLinkRead {
  readonly entries: readonly {
    readonly itemId: number;
    readonly playlistId: number;
    readonly id: string;
    readonly addedAt: number;
    readonly ytSong: string;
  }[];
  readonly library: readonly {
    readonly id: number;
    readonly title: string;
    readonly artist: string;
    readonly durationMs: number;
  }[];
  readonly held: readonly HeldPlaylistTrack[];
}

/** What a link reads of a Library song. */
const LINK_SONG = {
  id: schema.tracks.id,
  title: schema.tracks.title,
  artist: schema.tracks.artistCredit,
  durationMs: schema.tracks.durationMs,
};

/** The live YT Music and unavailable entries among [ids] (a select of item ids), in playlist order. */
const entriesToLink = (db: LibraryDatabase, ids: SQL): PlaylistLinkRead["entries"] => {
  const { playlistItems } = schema;
  return db
    .select({
      itemId: playlistItems.id,
      playlistId: playlistItems.playlistId,
      id: playlistItems.syncId,
      addedAt: playlistItems.addedAt,
      ytSong: playlistItems.ytSong,
    })
    .from(playlistItems)
    .where(and(isNotNull(playlistItems.ytSong), live, sql`${playlistItems.id} IN (${ids})`))
    .orderBy(asc(playlistItems.playlistId), ...IN_ORDER)
    .all()
    .flatMap(({ ytSong, ...entry }) => (ytSong === null ? [] : [{ ...entry, ytSong }]));
};

/**
 * The Library songs [entries]' playlists hold, of [library] alone unless it's the [whole] Library
 * or long: an entry can become only one of those, so only their places matter.
 */
const heldWhereLinked = (
  db: LibraryDatabase,
  entries: PlaylistLinkRead["entries"],
  library: PlaylistLinkRead["library"],
  whole: boolean,
): readonly HeldPlaylistTrack[] => {
  const { playlistItems } = schema;
  if (library.length === 0) return [];
  const holding =
    whole || library.length > LINK_CHUNK
      ? isNotNull(playlistItems.trackId)
      : inArray(
          playlistItems.trackId,
          library.map((song) => song.id),
        );
  return db
    .select({
      itemId: playlistItems.id,
      playlistId: playlistItems.playlistId,
      id: playlistItems.syncId,
      addedAt: playlistItems.addedAt,
      trackId: playlistItems.trackId,
    })
    .from(playlistItems)
    .where(
      and(
        holding,
        live,
        inArray(playlistItems.playlistId, [...new Set(entries.map((entry) => entry.playlistId))]),
      ),
    )
    .all()
    .flatMap(({ trackId, ...entry }) => (trackId === null ? [] : [{ ...entry, trackId }]));
};

/**
 * What `linkPlaylistEntries` reads, for the Library tracks [trackIds] (the
 * whole Library when not given): only the entries whose match title one of
 * those songs has, and the ones not keyed yet (#2702). Null when no playlist
 * holds such an entry (one small query while none holds a YT Music or
 * unavailable one).
 */
export const readPlaylistLinks = (
  db: LibraryDatabase,
  trackIds?: readonly number[],
): PlaylistLinkRead | null => {
  const { playlistItems, tracks } = schema;
  if (trackIds?.length === 0) return null;
  // Only songs with a file: a missing song isn't the Library having the song.
  const library: { id: number; title: string; artist: string; durationMs: number }[] = [];
  for (let i = 0; trackIds !== undefined && i < trackIds.length; i += LINK_CHUNK) {
    library.push(
      ...db
        .select(LINK_SONG)
        .from(tracks)
        .where(and(inArray(tracks.id, trackIds.slice(i, i + LINK_CHUNK)), hasFile))
        .all(),
    );
  }
  // Only the entries with these songs' match titles are read, by index, and the ones not keyed
  // yet (#1661, #2702): an entry is a song only when their match titles are equal. The whole
  // Library's titles stay in SQLite, but for songs saved before the column, whose title is
  // worked out here.
  const titles = [
    ...new Set(
      (trackIds === undefined
        ? db
            .select({ title: tracks.title })
            .from(tracks)
            .where(and(isNull(tracks.matchTitle), hasFile))
            .all()
        : library
      ).map((song) => recordingMatchTitle(song.title)),
    ),
  ].filter((title) => title !== "");
  if (trackIds !== undefined && titles.length === 0) return null;
  const libraryTitles =
    trackIds === undefined
      ? sql`UNION ALL SELECT match_title FROM tracks WHERE path IS NOT NULL AND match_title <> ''`
      : sql``;
  if (
    trackIds === undefined &&
    db
      .select({ id: playlistItems.id })
      .from(playlistItems)
      .where(and(isNotNull(playlistItems.ytSong), live))
      .limit(1)
      .get() === undefined
  )
    return null;
  // By the match titles' index: the entries' rowids first, so SQLite doesn't walk the
  // playlists' order index over every entry to save a sort of a few rows.
  const entries = entriesToLink(
    db,
    sql`SELECT id FROM playlist_items WHERE yt_song IS NOT NULL
          AND match_title IN (
            SELECT value FROM json_each(${JSON.stringify(titles)}) ${libraryTitles})
        UNION ALL
        SELECT id FROM playlist_items WHERE yt_song IS NOT NULL AND match_title IS NULL`,
  );
  if (entries.length === 0) return null;
  if (trackIds === undefined)
    library.push(...db.select(LINK_SONG).from(tracks).where(hasFile).orderBy(asc(tracks.id)).all());
  return { entries, library, held: heldWhereLinked(db, entries, library, trackIds === undefined) };
};

/**
 * `readPlaylistLinks` for what changed since the last link ([scope]), finding what the whole read
 * would: the entries of the changed playlists that share a title with a song, those of any
 * playlist that share one with a newly saved song, and every song with one of those titles, in
 * the whole read's order, so an entry several songs match becomes the same one.
 */
const readChangedPlaylistLinks = (
  db: LibraryDatabase,
  unlinked: readonly UnlinkedSong[],
  playlistIds: readonly number[],
): PlaylistLinkRead | null => {
  const { tracks } = schema;
  if (unlinked.length === 0 && playlistIds.length === 0) return null;
  const entries = entriesToLink(
    db,
    sql`SELECT id FROM playlist_items WHERE yt_song IS NOT NULL
          AND match_title IN (
            SELECT match_title FROM tracks WHERE path IS NOT NULL AND match_title <> ''
              AND id IN (SELECT value FROM json_each(${JSON.stringify(unlinked.map(({ id }) => id))})))
        UNION ALL
        SELECT id FROM playlist_items AS item WHERE yt_song IS NOT NULL AND match_title <> ''
          AND playlist_id IN (SELECT value FROM json_each(${JSON.stringify(playlistIds)}))
          AND EXISTS (
            SELECT 1 FROM tracks WHERE tracks.match_title = item.match_title AND path IS NOT NULL)`,
  );
  if (entries.length === 0) return null;
  const library = db
    .select(LINK_SONG)
    .from(tracks)
    .where(
      and(
        hasFile,
        sql`${tracks.matchTitle} IN (SELECT match_title FROM playlist_items
          WHERE id IN (SELECT value FROM json_each(${JSON.stringify(entries.map((e) => e.itemId))})))`,
      ),
    )
    .orderBy(asc(tracks.id))
    .all();
  return { entries, library, held: heldWhereLinked(db, entries, library, false) };
};

/** What a link reads in [scope] (`selectPlaylistLinkScope`). */
export const readPlaylistLinksIn = (
  db: LibraryDatabase,
  { unlinked, playlistIds }: PlaylistLinkScope,
): PlaylistLinkRead | null =>
  playlistIds === null
    ? readPlaylistLinks(db)
    : readChangedPlaylistLinks(db, unlinked, playlistIds);

/**
 * Which of [read]'s entries become Library songs and which are removed
 * (Core's `playlistEntryLinkSteps`), each entry's stored song decoded in a
 * step of its own.
 */
export function* playlistLinkSteps(
  read: PlaylistLinkRead | null,
): Generator<void, PlaylistEntryLinks> {
  if (read === null) return { links: [], drops: [] };
  const entries: StreamedPlaylistEntry[] = [];
  for (const { ytSong, ...entry } of read.entries) {
    const stored = decode(entry.playlistId, ytSong);
    if (stored !== null) entries.push({ ...entry, song: stored.song });
    yield;
  }
  return yield* playlistEntryLinkSteps(entries, read.library, read.held);
}

/**
 * Writes what linking found ([found]), stamped at [now]; returns how many
 * entries it changed. An entry already a Library song isn't written again,
 * and none becomes a song that has since left the Library or lost its file.
 * Run it inside the caller's transaction.
 */
export const writePlaylistLinks = (
  db: LibraryDatabase,
  now: number,
  found: PlaylistEntryLinks,
): number => {
  const { playlistItems, tracks } = schema;
  const linked = [...new Set(found.links.map(({ trackId }) => trackId))];
  const kept = new Set<number>();
  for (let i = 0; i < linked.length; i += LINK_CHUNK) {
    for (const { id } of db
      .select({ id: tracks.id })
      .from(tracks)
      .where(and(inArray(tracks.id, linked.slice(i, i + LINK_CHUNK)), hasFile))
      .all())
      kept.add(id);
  }
  let changed = 0;
  for (const { itemId, trackId, replaces } of found.links) {
    if (!kept.has(trackId)) continue;
    db.update(playlistItems)
      .set({ trackId, ytSong: null, ...stamped(playlistItems, now) })
      .where(and(eq(playlistItems.id, itemId), isNull(playlistItems.trackId), live))
      .run();
    changed++;
    if (replaces === undefined) continue;
    db.update(playlistItems)
      .set({ deleted: true, removedAt: null, ...stamped(playlistItems, now) })
      .where(
        and(inArray(playlistItems.id, [...replaces]), eq(playlistItems.trackId, trackId), live),
      )
      .run();
    changed += replaces.length;
  }
  for (let i = 0; i < found.drops.length; i += LINK_CHUNK) {
    db.update(playlistItems)
      .set({ deleted: true, ...stamped(playlistItems, now) })
      .where(
        and(
          inArray(playlistItems.id, found.drops.slice(i, i + LINK_CHUNK)),
          isNull(playlistItems.trackId),
        ),
      )
      .run();
  }
  return changed + found.drops.length;
};

/**
 * Turns the YT Music and unavailable entries of every playlist that the
 * Library tracks [trackIds] (just downloaded; the whole Library when not
 * given, as a scan does once it ends) positively are (Core's
 * `playlistEntryLinks`) into those tracks, in the same place; of the entries of
 * one track in a playlist, the one added first stays and the others are removed
 * (a tombstone). Each change is stamped at [now]. Returns how many entries it changed. Does
 * nothing (one small query) while no playlist holds such an entry. Run it
 * inside the caller's transaction. A scan's whole-library link runs these
 * same parts apart (`readPlaylistLinks`, `playlistLinkSteps`,
 * `writePlaylistLinks`), its read and steps off the JS thread's long holds.
 */
export const linkPlaylistEntries = (
  db: LibraryDatabase,
  now: number,
  trackIds?: readonly number[],
): number =>
  writePlaylistLinks(db, now, finishSteps(playlistLinkSteps(readPlaylistLinks(db, trackIds))));

/** `linkPlaylistEntries` for what changed since the last link, marked as done (`markPlaylistsLinked`). */
export const linkChangedPlaylistEntries = (
  db: LibraryDatabase,
  now: number,
  release: string | null,
): number => {
  const scope = selectPlaylistLinkScope(db, release);
  const found = finishSteps(playlistLinkSteps(readPlaylistLinksIn(db, scope)));
  const changed = writePlaylistLinks(db, now, found);
  markPlaylistsLinked(db, scope.unlinked, release);
  return changed;
};

/**
 * Whether every song [found] links an entry to still has its file: one that lost it since leaves
 * an entry another song may match, which a link marked as done would never look at again.
 */
export const linkedFilesStand = (db: LibraryDatabase, { links }: PlaylistEntryLinks): boolean => {
  const ids = JSON.stringify([...new Set(links.map(({ trackId }) => trackId))]);
  return (
    db.get<{ gone: number }>(sql`SELECT count(*) AS gone FROM json_each(${ids})
      WHERE value NOT IN (SELECT id FROM tracks WHERE path IS NOT NULL
        AND id IN (SELECT value FROM json_each(${ids})))`)?.gone === 0
  );
};

/**
 * Settles what Try Again's [answered] searches found in [playlistId] (Core's
 * `tryAgainSettles`): each unavailable entry found becomes its YT Music song
 * in its place, and of a song's entries in the playlist only the one added
 * first stays, the others removed (tombstones). Entries no longer unavailable (removed, or the
 * Library's song meanwhile) are left as they are. Each change is stamped at
 * [now]. Returns how many were found and how many searches failed.
 */
export const settleTryAgain = (
  db: LibraryDatabase,
  playlistId: number,
  answered: readonly TryAgainAnswered<YtAlbumSong>[],
  now: number,
): { readonly found: number; readonly failed: number } =>
  db.transaction((tx) => {
    const { playlists, playlistItems } = schema;
    const stillUnavailable = and(eq(playlistItems.playlistId, playlistId), live, storedUnavailable);
    const waiting = new Map(
      chunks(answered.map(({ search }) => search.itemId)).flatMap((ids) =>
        tx
          .select({
            itemId: playlistItems.id,
            id: playlistItems.syncId,
            addedAt: playlistItems.addedAt,
          })
          .from(playlistItems)
          .where(and(inArray(playlistItems.id, ids), stillUnavailable))
          .all()
          .map(({ itemId, ...added }) => [itemId, added] as const),
      ),
    );
    // What the playlist holds of the songs found, so none goes in twice.
    const candidates = tryAgainSettles(answered, waiting, []).replace.map(
      ({ song }): PlaylistSong => ({ source: "stream", song }),
    );
    const { replace, drops, found, failed } = tryAgainSettles(
      answered,
      waiting,
      heldEntriesAmong(tx, playlistId, candidates),
    );
    for (const { itemId, song } of replace) {
      const songs = songsOfItems(tx, [itemId]);
      const ytSong = writePlaylistEntrySong({ source: "stream", song });
      tx.update(playlistItems)
        .set({ ytSong, matchTitle: storedMatchTitle(ytSong), ...stamped(playlistItems, now) })
        .where(eq(playlistItems.id, itemId))
        .run();
      // The entry's song is the one found: it streams its video from now on (#2475).
      songsTakeVideo(tx, songs, song);
    }
    for (const ids of chunks(drops)) {
      tx.update(playlistItems)
        .set({ deleted: true, ...stamped(playlistItems, now) })
        .where(inArray(playlistItems.id, ids))
        .run();
    }
    if (replace.length + drops.length > 0)
      tx.update(playlists).set({ updatedAt: now }).where(eq(playlists.id, playlistId)).run();
    return { found, failed };
  });

/**
 * Settles the unsearched song [song] as [becomes] (Core's `settleUnsearched`:
 * the YT Music song found, or the unavailable song not found) in every
 * playlist that holds it: each entry holding it (by what Spotify listed,
 * `unsearchedTrackId`) becomes that song in its place; a playlist that then
 * holds the song twice keeps the entry added first (Core's `unsearchedSettles`).
 * Each change is stamped at [now], so the Wave account carries it to the
 * other phones. Returns how many entries were rewritten and removed, and
 * the playlists that held it.
 */
export const settleUnsearchedEntries = (
  db: LibraryDatabase,
  song: UnsearchedSong,
  becomes: PlaylistSong,
  now: number,
): UnsearchedEntriesSettled =>
  db.transaction((tx) => {
    const { playlists, playlistItems } = schema;
    const key = unsearchedTrackId(song);
    const holders = tx
      .select({
        itemId: playlistItems.id,
        playlistId: playlistItems.playlistId,
        id: playlistItems.syncId,
        addedAt: playlistItems.addedAt,
        ytSong: sql<string>`${playlistItems.ytSong}`,
      })
      .from(playlistItems)
      .where(and(live, sql`${storedUnsearchedTitle} = ${song.title}`))
      .orderBy(asc(playlistItems.playlistId), ...IN_ORDER)
      .all()
      .flatMap(({ ytSong, ...entry }) => {
        const stored = decode(entry.playlistId, ytSong);
        return stored?.source === "unsearched" && unsearchedTrackId(stored.song) === key
          ? [{ ...entry, listed: stored.song }]
          : [];
      });
    if (holders.length === 0) return { rewritten: 0, removed: 0, playlistIds: [] };
    const playlistIds = [...new Set(holders.map((holder) => holder.playlistId))];
    const held = playlistIds.flatMap((playlistId) => heldEntriesAmong(tx, playlistId, [becomes]));
    const { rewrites, drops } = unsearchedSettles(holders, becomes, held);
    const listedBy = new Map(holders.map((holder) => [holder.itemId, holder.listed]));
    const songs = songsOfItems(tx, rewrites);
    for (const itemId of rewrites) {
      // Not found, each entry keeps what its own listing kept (Spotify's cover with it).
      const listed = listedBy.get(itemId);
      const entry: PlaylistSong =
        becomes.source === "unavailable" && listed !== undefined
          ? { source: "unavailable", song: { ...listed, reason: becomes.song.reason } }
          : becomes;
      const ytSong = entry.source === "library" ? null : writePlaylistEntrySong(entry);
      tx.update(playlistItems)
        .set({
          trackId: entry.source === "library" ? entry.trackId : null,
          ytSong,
          matchTitle: storedMatchTitle(ytSong),
          ...stamped(playlistItems, now),
        })
        .where(eq(playlistItems.id, itemId))
        .run();
    }
    // The entries' song is the one found: it streams its video from now on (#2475).
    if (becomes.source === "stream") songsTakeVideo(tx, songs, becomes.song);
    for (let i = 0; i < drops.length; i += LINK_CHUNK) {
      tx.update(playlistItems)
        .set({ deleted: true, ...stamped(playlistItems, now) })
        .where(inArray(playlistItems.id, drops.slice(i, i + LINK_CHUNK)))
        .run();
    }
    tx.update(playlists).set({ updatedAt: now }).where(inArray(playlists.id, playlistIds)).run();
    return { rewritten: rewrites.length, removed: drops.length, playlistIds };
  });

/** What settling an unsearched song changed (`settleUnsearchedEntries`). */
export interface UnsearchedEntriesSettled {
  readonly rewritten: number;
  readonly removed: number;
  /** The playlists that held it. */
  readonly playlistIds: readonly number[];
}

/** A playlist's unsearched songs, top to bottom (`selectUnsearchedEntries`). */
export interface PlaylistUnsearched {
  readonly playlistId: number;
  readonly songs: readonly UnsearchedSong[];
}

/**
 * The stored songs [which] picks among the entries playlists hold (not
 * removed, in a playlist not deleted), each with its playlist.
 */
const liveStoredSongs = (db: LibraryDatabase, which: SQL | undefined) => {
  const { playlists, playlistItems } = schema;
  return db
    .select({ playlistId: playlistItems.playlistId, ytSong: sql<string>`${playlistItems.ytSong}` })
    .from(playlistItems)
    .innerJoin(playlists, eq(playlists.id, playlistItems.playlistId))
    .where(and(live, livePlaylist, which));
};

/**
 * Every playlist holding unsearched entries, with them top to bottom, for
 * the background fill (Core's `nextFillStep`). Only those entries are
 * decoded; a deleted playlist's aren't read.
 */
export const selectUnsearchedEntries = (db: LibraryDatabase): PlaylistUnsearched[] => {
  // Every decodable unsearched entry has a text title. Walk just that index range.
  const rows = db.all<{ playlistId: number; ytSong: string }>(sql`
    SELECT playlist_items.playlist_id AS playlistId, playlist_items.yt_song AS ytSong
    FROM playlist_items INDEXED BY playlist_items_unsearched_title_idx CROSS JOIN playlists
    WHERE playlists.id = playlist_items.playlist_id AND ${storedUnsearchedTitle} >= ''
      AND ${live} AND ${livePlaylist} AND ${storedUnsearched}
    ORDER BY playlist_items.playlist_id, playlist_items.order_key, playlist_items.sync_id`);
  const byPlaylist = new Map<number, UnsearchedSong[]>();
  for (const { playlistId, ytSong } of rows) {
    const stored = decode(playlistId, ytSong);
    if (stored?.source !== "unsearched") continue;
    const songs = byPlaylist.get(playlistId) ?? [];
    songs.push(stored.song);
    byPlaylist.set(playlistId, songs);
  }
  return [...byPlaylist].map(([playlistId, songs]) => ({ playlistId, songs }));
};

/**
 * A page of the video ids of the YT Music entries in the owner's playlists,
 * for Discover's Magic Queue row (Core's `MagicQueuePool`): ids only, no song
 * decoded. A video the Library has as a file is left out (it's in the pool as
 * the Library's song); unsearched and unavailable entries have no video id.
 * Walks entry ids, so a page's rows are bounded whatever the entries hold; a
 * video in several entries can come back on several pages. Next page: `next`.
 */
export const selectPlaylistEntryVideoIdsPage = (
  db: LibraryDatabase,
  after: number,
  whole = false,
): VideoPage<number> => {
  const rows = playlistEntryVideoRows(db, after, whole);
  return {
    videos: videoIdsOf(rows),
    next: whole ? null : (rows.at(-1)?.id ?? null),
  };
};

/** The rows `selectPlaylistEntryVideoIdsPage` reads. */
const playlistEntryVideoRows = (db: LibraryDatabase, after: number, whole: boolean) => {
  const { playlists, playlistItems, tracks } = schema;
  return db.all<{ id: number; videoId: unknown }>(sql`
    SELECT ${playlistItems.id} AS id, CASE
      WHEN ${playlistItems.ytSong} IS NOT NULL AND ${live} AND ${livePlaylist}
        AND NOT EXISTS (SELECT 1 FROM ${tracks}
          WHERE ${tracks.videoId} = ${storedVideoId} AND ${hasFile})
      THEN ${storedVideoId} END AS videoId
    FROM ${playlistItems} JOIN ${playlists} ON ${playlists.id} = ${playlistItems.playlistId}
    WHERE ${playlistItems.id} > ${after}
    ORDER BY ${playlistItems.id} ${whole ? sql`` : sql`LIMIT ${VIDEO_PAGE_ROWS}`}`);
};

/**
 * Home's playlist seed pool as SQLite reads it from `playlist_items_video_idx`
 * (#1583): the video of each entry `selectPlaylistEntryVideoIdsPage` gives
 * one for. Its column is `videoId`; [where] narrows it further. The `+` keeps
 * the planner off the playlist index, so the video index gives the videos in
 * order, each once, with no sort.
 */
const seedPoolRows = (where: SQL = sql`1`) => {
  const { playlists, playlistItems, tracks } = schema;
  return sql`SELECT DISTINCT ${storedVideoId} AS videoId FROM ${playlistItems}
    WHERE ${playlistItems.ytSong} IS NOT NULL AND NOT ${playlistItems.deleted}
      AND ${storedVideoId} IS NOT NULL AND ${storedVideoId} <> ''
      AND +${playlistItems.playlistId} IN (SELECT ${playlists.id} FROM ${playlists} WHERE ${livePlaylist})
      AND NOT EXISTS (SELECT 1 FROM ${tracks} WHERE ${tracks.videoId} = ${storedVideoId} AND ${hasFile})
      AND ${where}`;
};

/** Every page of `selectPlaylistEntryVideoIdsPage` in one statement, each video once (#1351, #1583). */
export const selectPlaylistEntryVideoIds = (db: LibraryDatabase): string[] =>
  finishSteps(uniqueVideosSteps(playlistEntryVideoIdRows(db)));

/**
 * What `selectPlaylistEntryVideoIds` reads: one statement, each video once
 * (SQLite deduplicates them), its rows left to `uniqueVideosSteps` (#1452).
 */
export const playlistEntryVideoIdRows = (db: LibraryDatabase) => [
  db.all<{ videoId: unknown }>(seedPoolRows()),
];

/**
 * Which of [videoIds] Home's playlist seed pool holds (`selectPlaylistEntryVideoIds`),
 * each once, in no particular order: one statement whose rows are the hits (#1583).
 */
export const selectPlaylistSeedsAmong = (
  db: LibraryDatabase,
  videoIds: readonly string[],
): string[] => {
  if (videoIds.length === 0) return [];
  return videoIdsOf(
    db.all<{ videoId: unknown }>(seedPoolRows(sql`${storedVideoId} IN ${jsonList(videoIds)}`)),
  );
};

/** A draw from Home's playlist seed pool: how many it holds less those left out, and those drawn. */
export interface PlaylistSeedDraw {
  readonly size: number;
  readonly videoIds: readonly string[];
}

/**
 * Up to [count] videos of Home's playlist seed pool (`selectPlaylistEntryVideoIds`)
 * other than [leftOut], each once, drawn at random by SQLite, each as likely,
 * with how many the pool holds less [leftOut]: one statement whose rows are
 * the drawn ones, so the pool never comes into JavaScript (#1583).
 */
export const selectPlaylistSeedDraw = (
  db: LibraryDatabase,
  count: number,
  leftOut: readonly string[],
): PlaylistSeedDraw => {
  const where = leftOut.length === 0 ? sql`1` : sql`${storedVideoId} NOT IN ${jsonList(leftOut)}`;
  const pool = seedPoolRows(where);
  if (count <= 0) {
    const row = db.get<{ size: number }>(sql`SELECT count(*) AS size FROM (${pool})`);
    return { size: row?.size ?? 0, videoIds: [] };
  }
  const rows = db.all<{ videoId: unknown; size: number }>(
    sql`SELECT videoId, count(*) OVER () AS size FROM (${pool}) ORDER BY random() LIMIT ${count}`,
  );
  return { size: rows[0]?.size ?? 0, videoIds: videoIdsOf(rows) };
};

/**
 * The YT Music songs the owner's playlists hold as [videoIds], one per video
 * (`selectPlaylistEntryVideoIdsPage`), in no particular order; a video no
 * playlist holds any more is left out. Only those entries are decoded.
 */
export const selectPlaylistEntrySongs = (
  db: LibraryDatabase,
  videoIds: readonly string[],
): YtAlbumSong[] => {
  if (videoIds.length === 0) return [];
  const rows = liveStoredSongs(
    db,
    and(isNotNull(schema.playlistItems.ytSong), sql`${storedVideoId} IN ${jsonList(videoIds)}`),
  ).all();
  const songs = new Map<string, YtAlbumSong>();
  for (const { playlistId, ytSong } of rows) {
    const stored = decode(playlistId, ytSong);
    if (stored?.source === "stream" && !songs.has(stored.song.videoId))
      songs.set(stored.song.videoId, stored.song);
  }
  return [...songs.values()];
};

/** A playlist's mosaic: thumbnails for lists and menus, full-size covers for its screen's header. */
export interface PlaylistCovers {
  readonly thumbPaths: readonly string[];
  readonly artworkPaths: readonly string[];
}

/** The most tiles a mosaic has (Core's `playlistMosaic`). */
const MOSAIC_TILES = 4;

/** Playlist entries `pi` of [playlists] (one id or several), or of every playlist when not given. */
const entriesOf = (playlists: number | readonly number[] | undefined) =>
  playlists === undefined
    ? sql`1`
    : typeof playlists === "number"
      ? sql`pi.playlist_id = ${playlists}`
      : sql`pi.playlist_id IN ${jsonList(playlists)}`;

/** Up to this many playlists' mosaics are found by walking each from its top (`walkCovers`). */
const WALKED_MOSAICS = 4;

/**
 * The playlist order index lets SQLite stop as soon as the mosaic fills.
 * Only local art has separate paths. Keep the URL in one column so SQLite
 * extracts it just once per entry, even for thousands of repeats.
 */
const walkCovers = (db: LibraryDatabase, playlistId: number): PlaylistCovers | null => {
  type Tile = { cover: string; thumbPath: string | null; path: string | null };
  const tiles = new Map<string, Tile>();
  const read = (limit: number, offset: number, source = sql`playlist_items`) => {
    // substr matches the text reader, which stops at an embedded NUL, before DISTINCT.
    const rows = db.all<Tile>(sql`
      SELECT DISTINCT coalesce(aw.hash, substr(json_extract(pi.yt_song, '$.artworkUrl'), 1)) AS cover,
        aw.thumb_path AS thumbPath, aw.path
      FROM ${source} pi
      LEFT JOIN tracks t ON t.id = pi.track_id
      LEFT JOIN albums al ON al.id = t.album_id
      LEFT JOIN artwork aw ON aw.hash = al.artwork_hash
      WHERE pi.playlist_id = ${playlistId} AND NOT pi.deleted
        AND (aw.hash IS NOT NULL OR CASE WHEN json_valid(pi.yt_song)
          THEN json_type(pi.yt_song, '$.artworkUrl') = 'text' END)
      ORDER BY pi.order_key, pi.sync_id
      LIMIT ${limit} OFFSET ${offset}`);
    for (const row of rows) {
      if (!tiles.has(row.cover)) tiles.set(row.cover, row);
      if (tiles.size === MOSAIC_TILES) break;
    }
    return rows.length;
  };
  // A local file and a URL can share a key. Each key has at most two
  // forms, so the seventh distinct form always supplies a fourth tile.
  const count = read(MOSAIC_TILES, 0);
  if (count === MOSAIC_TILES && tiles.size < MOSAIC_TILES) {
    // Try the top entries before looking for all remaining forms. Otherwise
    // a complete mosaic at entry five can cause a scan of a long tail.
    const remaining = MOSAIC_TILES - 1;
    const found = read(
      remaining,
      count,
      sql`(
      SELECT track_id, yt_song, playlist_id, deleted, order_key, sync_id
      FROM playlist_items WHERE playlist_id = ${playlistId}
      ORDER BY order_key, sync_id LIMIT 16
    )`,
    );
    if (tiles.size < MOSAIC_TILES && found < remaining) read(remaining - found, count + found);
  }
  if (tiles.size === 0) return null;
  const covers = [...tiles.values()];
  return {
    thumbPaths: playlistMosaic(covers.map((row) => row.thumbPath ?? row.cover)),
    artworkPaths: playlistMosaic(covers.map((row) => row.path ?? row.cover)),
  };
};

/**
 * Each playlist's mosaic (Core's `playlistMosaic`), from what it holds in
 * playlist order: a Library track's album cover (a file), a YT Music entry's
 * cover (YouTube's address). Only [playlists]' when given (one id or several).
 * SQLite picks each playlist's first four different covers, so only those are read.
 */
export const selectPlaylistCovers = (
  db: LibraryDatabase,
  playlists?: number | readonly number[],
): Map<number, PlaylistCovers> => {
  if (typeof playlists === "number") playlists = [playlists];
  if (playlists !== undefined && playlists.length <= WALKED_MOSAICS) {
    const mosaics = new Map<number, PlaylistCovers>();
    for (const id of playlists) {
      const covers = walkCovers(db, id);
      if (covers !== null) mosaics.set(id, covers);
    }
    return mosaics;
  }
  return groupedCovers(db, playlists);
};

const groupedCovers = (
  db: LibraryDatabase,
  playlists?: readonly number[],
): Map<number, PlaylistCovers> => {
  const inPlaylist = entriesOf(playlists);
  // A cover is an artwork row (its file and thumbnail) or an entry's address
  // (both at once); unreadable stored songs give none.
  const rows = db.all<{ playlistId: number; thumbPath: string; path: string }>(sql`
    WITH items AS (
      SELECT pi.playlist_id, pi.order_key, pi.sync_id, al.artwork_hash,
        CASE WHEN json_valid(pi.yt_song) THEN
          CASE json_type(pi.yt_song, '$.artworkUrl')
            WHEN 'text' THEN json_extract(pi.yt_song, '$.artworkUrl')
          END
        END AS url
      FROM playlist_items pi
      LEFT JOIN tracks t ON t.id = pi.track_id
      LEFT JOIN albums al ON al.id = t.album_id
      WHERE NOT pi.deleted AND ${inPlaylist}
    ),
    covers AS (
      SELECT items.playlist_id, items.order_key, items.sync_id,
        coalesce(aw.hash, items.url) AS cover,
        coalesce(aw.thumb_path, items.url) AS thumb_path,
        coalesce(aw.path, items.url) AS path
      FROM items
      LEFT JOIN artwork aw ON aw.hash = items.artwork_hash
    ),
    firsts AS (
      SELECT *, row_number() OVER (
        PARTITION BY playlist_id, cover ORDER BY order_key, sync_id
      ) AS seen
      FROM covers
      WHERE cover IS NOT NULL
    ),
    tiles AS (
      SELECT *, row_number() OVER (
        PARTITION BY playlist_id ORDER BY order_key, sync_id
      ) AS tile
      FROM firsts
      WHERE seen = 1
    )
    SELECT playlist_id AS playlistId, thumb_path AS thumbPath, path
    FROM tiles
    WHERE tile <= ${MOSAIC_TILES}
    ORDER BY playlist_id, tile`);
  const grouped = new Map<number, { thumbs: string[]; paths: string[] }>();
  for (const row of rows) {
    let group = grouped.get(row.playlistId);
    if (group === undefined) {
      group = { thumbs: [], paths: [] };
      grouped.set(row.playlistId, group);
    }
    group.thumbs.push(row.thumbPath);
    group.paths.push(row.path);
  }
  return new Map(
    [...grouped].map(([id, group]) => [
      id,
      { thumbPaths: playlistMosaic(group.thumbs), artworkPaths: playlistMosaic(group.paths) },
    ]),
  );
};

/** How many songs a playlist holds, how long they play, and how many of them are unavailable. */
export interface PlaylistTotals {
  readonly trackCount: number;
  readonly durationMs: number;
  /** Its unavailable entries, counted in [trackCount] too. */
  readonly unavailableCount: number;
  /** Its entries of unknown length (adding nothing to [durationMs]): a selection says "at least". */
  readonly unknownLengthCount: number;
}

/**
 * Whether the stored YT Music song `pi.yt_song` is one Core's
 * `readPlaylistYtSong` reads: an object with a video id, a title, artists
 * (names), an album and a cover (each a text or null) and a length (a number
 * or null). SQLite checks it without handing the song to JavaScript.
 */
const READABLE_YT_SONG = sql`CASE
  WHEN NOT json_valid(pi.yt_song) THEN 0
  WHEN json_type(pi.yt_song) <> 'object' THEN 0
  ELSE coalesce(
    json_type(pi.yt_song, '$.videoId') = 'text'
      AND json_extract(pi.yt_song, '$.videoId') <> ''
      AND json_type(pi.yt_song, '$.title') = 'text'
      AND json_type(pi.yt_song, '$.artists') = 'array'
      AND NOT EXISTS (
        SELECT 1 FROM json_each(pi.yt_song, '$.artists') WHERE json_each.type <> 'text')
      AND json_type(pi.yt_song, '$.album') IN ('null', 'text')
      AND json_type(pi.yt_song, '$.artworkUrl') IN ('null', 'text')
      AND json_type(pi.yt_song, '$.durationMs') IN ('null', 'integer', 'real'),
    0)
END`;

/**
 * Whether the stored song `pi.yt_song` is an unavailable song Core's
 * `readPlaylistEntrySong` reads (and not a YT Music song): marked by why it's
 * unavailable, with a title, artists (names), an album and a cover (each a
 * text or null) and a length (a number or null).
 */
const READABLE_UNAVAILABLE_SONG = sql`CASE
  WHEN NOT json_valid(pi.yt_song) THEN 0
  WHEN json_type(pi.yt_song) <> 'object' THEN 0
  WHEN ${READABLE_YT_SONG} THEN 0
  ELSE coalesce(
    json_extract(pi.yt_song, '$.unavailable') IN ('notFound', 'localFile')
      AND json_type(pi.yt_song, '$.unavailable') = 'text'
      AND json_type(pi.yt_song, '$.title') = 'text'
      AND json_type(pi.yt_song, '$.artists') = 'array'
      AND NOT EXISTS (
        SELECT 1 FROM json_each(pi.yt_song, '$.artists') WHERE json_each.type <> 'text')
      AND json_type(pi.yt_song, '$.album') IN ('null', 'text')
      AND json_type(pi.yt_song, '$.artworkUrl') IN ('null', 'text')
      AND json_type(pi.yt_song, '$.durationMs') IN ('null', 'integer', 'real'),
    0)
END`;

/**
 * Whether the stored song `pi.yt_song` is an unsearched song Core's
 * `readPlaylistEntrySong` reads (and not a YT Music song): marked
 * unsearched, with a title, artists (names), an album and a cover (each a
 * text or null) and a length (a number or null).
 */
const READABLE_UNSEARCHED_SONG = sql`CASE
  WHEN NOT json_valid(pi.yt_song) THEN 0
  WHEN json_type(pi.yt_song) <> 'object' THEN 0
  WHEN ${READABLE_YT_SONG} THEN 0
  ELSE coalesce(
    json_type(pi.yt_song, '$.unsearched') = 'true'
      AND json_type(pi.yt_song, '$.title') = 'text'
      AND json_type(pi.yt_song, '$.artists') = 'array'
      AND NOT EXISTS (
        SELECT 1 FROM json_each(pi.yt_song, '$.artists') WHERE json_each.type <> 'text')
      AND json_type(pi.yt_song, '$.album') IN ('null', 'text')
      AND json_type(pi.yt_song, '$.artworkUrl') IN ('null', 'text')
      AND json_type(pi.yt_song, '$.durationMs') IN ('null', 'integer', 'real'),
    0)
END`;

/** Live entries the playlist can read; a Library entry with no track is left out. Uses aliases pi/t. */
const READABLE_PLAYLIST_ENTRY = sql`NOT pi.deleted
  AND CASE WHEN pi.track_id IS NOT NULL THEN t.id IS NOT NULL
    ELSE ${READABLE_YT_SONG} OR ${READABLE_UNSEARCHED_SONG} OR ${READABLE_UNAVAILABLE_SONG} END`;

/**
 * Each playlist's song count and length (only [playlists]' when given: one id
 * or several), YT Music, unsearched and unavailable entries included (one of
 * unknown length adds nothing to it, and is counted), and how many are
 * unavailable (an unsearched one isn't). An entry whose stored song can't be read is left
 * out, as the playlist's list leaves it out (`selectPlaylistEntries`, with
 * Core's `readPlaylistEntrySong`; SQLite makes the same checks here,
 * `READABLE_YT_SONG`, `READABLE_UNSEARCHED_SONG`, `READABLE_UNAVAILABLE_SONG`).
 * Playlists holding nothing are left out.
 */
export const selectPlaylistTotals = (
  db: LibraryDatabase,
  playlists?: number | readonly number[],
): Map<number, PlaylistTotals> => {
  const rows = db.all<PlaylistTotals & { playlistId: number }>(sql`
    SELECT pi.playlist_id AS playlistId, count(*) AS trackCount,
      coalesce(sum(CASE
        WHEN pi.track_id IS NOT NULL THEN t.duration_ms
        WHEN json_valid(pi.yt_song) THEN json_extract(pi.yt_song, '$.durationMs')
      END), 0) AS durationMs,
      coalesce(sum(CASE WHEN pi.track_id IS NULL THEN ${READABLE_UNAVAILABLE_SONG} ELSE 0 END), 0)
        AS unavailableCount,
      coalesce(sum(CASE
        WHEN pi.track_id IS NOT NULL THEN t.duration_ms IS NULL OR t.duration_ms <= 0
        WHEN json_valid(pi.yt_song) THEN coalesce(json_extract(pi.yt_song, '$.durationMs') <= 0, 1)
        ELSE 1
      END), 0) AS unknownLengthCount
    FROM playlist_items pi
    LEFT JOIN tracks t ON t.id = pi.track_id
    WHERE ${READABLE_PLAYLIST_ENTRY} AND ${entriesOf(playlists)}
    GROUP BY pi.playlist_id`);
  return new Map(rows.map(({ playlistId, ...total }) => [playlistId, total]));
};

const NO_COVERS = { thumbPaths: [], artworkPaths: [] } as const;
const NO_SONGS = {
  trackCount: 0,
  durationMs: 0,
  unavailableCount: 0,
  unknownLengthCount: 0,
} as const;

/** A playlist's artwork, totals and newest entry date, shared by lists, cards and its page. */
interface PlaylistSummary {
  readonly covers: PlaylistCovers;
  readonly totals: PlaylistTotals;
  readonly lastEntryAddedAt: number | null;
}

interface OpeningSummary extends PlaylistSummary {
  readonly uncertain?: readonly [number, string][];
}

// Replay only the original ambiguous values. The live playlist may already be gone.
const originalSummary = (db: LibraryDatabase, snapshot: OpeningSummary): PlaylistSummary => {
  const { uncertain, ...summary } = snapshot;
  if (!uncertain) return snapshot;
  return readBatches<{ addedAt: number | null }, PlaylistSummary>(db, snapshot, function* () {
    let newest = summary.lastEntryAddedAt;
    const batchSize = 256;
    for (let i = 0; i < uncertain.length; i += batchSize) {
      const values = uncertain
        .slice(i, i + batchSize)
        .map(([date, text]) => sql`(${date}, ${text})`);
      const { addedAt } = yield sql`
        WITH pi(added_at, yt_song) AS (VALUES ${sql.join(values, sql`, `)})
        SELECT max(added_at) AS addedAt FROM pi
        WHERE ${READABLE_YT_SONG} OR ${READABLE_UNSEARCHED_SONG} OR ${READABLE_UNAVAILABLE_SONG}`;
      if (addedAt !== null && (newest === null || addedAt > newest)) newest = addedAt;
    }
    return { ...summary, lastEntryAddedAt: newest };
  });
};

/**
 * Per database, each playlist's summary as last worked out, with the
 * revisions it was worked out at (`playlistRevisions`: the playlist's, then
 * the Library's). Holds one per live playlist at most: Library › Playlists
 * drops deleted ones.
 */
const summaryCache = new WeakMap<
  object,
  Map<
    number,
    {
      readonly at: string;
      readonly own: number;
      readonly streams: PartSums | null;
      readonly summary: PlaylistSummary;
    }
  >
>();

/** Every playlist's top entries in one statement; those with too few covers there are read whole. */
const firstCovers = (db: LibraryDatabase, ids: readonly number[]): Map<number, PlaylistCovers> => {
  const FIRST_WALK = 16;
  const found = new Map<number, PlaylistCovers>();
  const short: number[] = [];
  for (const { id, tops } of db.all<{ id: number; tops: string }>(sql`
    SELECT ids.value AS id, (
      SELECT json_group_array(json_array(coalesce(aw.hash, items.url),
        coalesce(aw.thumb_path, items.url), coalesce(aw.path, items.url)))
      FROM (
        SELECT al.artwork_hash,
          CASE WHEN json_valid(pi.yt_song) THEN
            CASE json_type(pi.yt_song, '$.artworkUrl')
              WHEN 'text' THEN json_extract(pi.yt_song, '$.artworkUrl')
            END
          END AS url
        FROM playlist_items pi
        LEFT JOIN tracks t ON t.id = pi.track_id
        LEFT JOIN albums al ON al.id = t.album_id
        WHERE pi.playlist_id = ids.value AND NOT pi.deleted
        ORDER BY pi.order_key, pi.sync_id
        LIMIT ${FIRST_WALK}
      ) AS items LEFT JOIN artwork aw ON aw.hash = items.artwork_hash) AS tops
    FROM json_each(${JSON.stringify(ids)}) AS ids`)) {
    const rows = JSON.parse(tops) as [string | null, string, string][];
    const tiles = new Map<string, readonly [string, string]>();
    for (const [cover, thumb, path] of rows)
      if (cover !== null && !tiles.has(cover) && tiles.size < MOSAIC_TILES)
        tiles.set(cover, [thumb, path]);
    if (tiles.size < MOSAIC_TILES && rows.length === FIRST_WALK) short.push(id);
    else if (tiles.size > 0)
      found.set(id, {
        thumbPaths: playlistMosaic([...tiles.values()].map(([thumb]) => thumb)),
        artworkPaths: playlistMosaic([...tiles.values()].map(([, path]) => path)),
      });
  }
  if (short.length > 0)
    for (const [id, covers] of selectPlaylistCovers(db, short)) found.set(id, covers);
  return found;
};
interface PartSums extends PlaylistTotals {
  readonly playlistId: number;
  readonly addedAt: number;
}
/**
 * [playlistIds]' mosaics, totals and newest entry dates. Those whose entries (or the Library's
 * tracks, albums and covers) changed since they were last worked out are
 * worked out again, together; the others are taken as they were. SQLite's
 * triggers keep the revisions (migration 0022), so every write counts: this
 * phone's edits, pulled ones, links to downloads, songs leaving the Library.
 * Not for use inside a write transaction that may roll back.
 */
const playlistSummaries = (
  db: LibraryDatabase,
  playlistIds: readonly number[],
  /** Totals the caller just counted (a page from the entries it read): not counted again. */
  counted?: {
    readonly at: string;
    readonly snapshot?: OpeningSummary;
    readonly totals: PlaylistTotals;
    readonly streams?: PartSums | null;
  },
): Map<number, PlaylistSummary> => {
  let cache = summaryCache.get(readDatabaseKey(db));
  if (cache === undefined) {
    cache = new Map();
    summaryCache.set(readDatabaseKey(db), cache);
  }
  const revisions = new Map(
    db
      .select()
      .from(schema.playlistRevisions)
      .where(
        playlistIds.length === 1
          ? inArray(schema.playlistRevisions.playlistId, [LIBRARY_REVISION, playlistIds[0]!])
          : gte(schema.playlistRevisions.playlistId, LIBRARY_REVISION),
      )
      .all()
      .map((row) => [row.playlistId, row.revision]),
  );
  const library = revisions.get(LIBRARY_REVISION) ?? 0;
  const at = (id: number): string => `${revisions.get(id) ?? 0}:${library}`;
  // A stepped opening can outlive its snapshot. Return that snapshot to its
  // caller alone, never writing its totals into the cache for a different revision.
  if (counted?.snapshot && counted.at !== at(playlistIds[0]!))
    return new Map([[playlistIds[0]!, originalSummary(db, counted.snapshot)]]);
  const stale = playlistIds.filter((id) => cache.get(id)?.at !== at(id));
  if (stale.length > 0) {
    const covers = counted?.snapshot
      ? new Map([[playlistIds[0]!, counted.snapshot.covers]])
      : stale.length <= WALKED_MOSAICS
        ? selectPlaylistCovers(db, stale)
        : firstCovers(db, stale);
    // Only edits to this playlist invalidate the streamed entries' totals.
    const own = (id: number) => revisions.get(id) ?? 0;

    const parts = new Map<number, PartSums | null>();
    const unread = stale.filter((id) => {
      if (cache.get(id)?.own === own(id)) return false;
      if (counted?.at !== at(id) || counted.streams === undefined) return true;
      parts.set(id, counted.streams);
      return false;
    });
    if (unread.length > 0) {
      const read = new Map(
        db
          .all<PartSums>(
            sql`SELECT pi.playlist_id AS playlistId, count(*) AS trackCount,
          coalesce(sum(CASE WHEN json_valid(pi.yt_song) THEN json_extract(pi.yt_song, '$.durationMs') END), 0) AS durationMs,
          coalesce(sum(${READABLE_UNAVAILABLE_SONG}), 0) AS unavailableCount,
          coalesce(sum(CASE WHEN json_valid(pi.yt_song) THEN coalesce(json_extract(pi.yt_song, '$.durationMs') <= 0, 1) ELSE 1 END), 0) AS unknownLengthCount,
          max(pi.added_at) AS addedAt
        FROM playlist_items pi INDEXED BY playlist_items_playlist_order_idx
        WHERE pi.track_id IS NULL AND NOT pi.deleted AND (${READABLE_YT_SONG} OR ${READABLE_UNSEARCHED_SONG} OR ${READABLE_UNAVAILABLE_SONG}) AND ${entriesOf(unread)}
        GROUP BY pi.playlist_id`,
          )
          .map((row) => [row.playlistId, row]),
      );
      for (const id of unread) parts.set(id, read.get(id) ?? null);
    }
    const files = new Map(
      db
        .all<PartSums>(
          sql`SELECT pi.playlist_id AS playlistId, count(*) AS trackCount,
          coalesce(sum(t.duration_ms), 0) AS durationMs, 0 AS unavailableCount,
          coalesce(sum(t.duration_ms IS NULL OR t.duration_ms <= 0), 0) AS unknownLengthCount,
          max(pi.added_at) AS addedAt
        FROM playlist_items pi JOIN tracks t ON t.id = pi.track_id
        WHERE NOT pi.deleted AND ${entriesOf(stale)}
        GROUP BY pi.playlist_id`,
        )
        .map((row) => [row.playlistId, row]),
    );
    for (const id of stale) {
      const streams = parts.has(id) ? (parts.get(id) ?? null) : (cache.get(id)?.streams ?? null);
      const filesHere = files.get(id);
      const lastEntryAddedAt =
        streams === null
          ? (filesHere?.addedAt ?? null)
          : Math.max(streams.addedAt, filesHere?.addedAt ?? -Infinity);
      countSummarized(id);
      cache.set(id, {
        at: at(id),
        own: own(id),
        streams,
        summary: {
          covers: covers.get(id) ?? NO_COVERS,
          totals:
            counted?.at === at(id)
              ? counted.totals
              : {
                  trackCount: (streams?.trackCount ?? 0) + (filesHere?.trackCount ?? 0),
                  durationMs: (streams?.durationMs ?? 0) + (filesHere?.durationMs ?? 0),
                  unavailableCount: streams?.unavailableCount ?? 0,
                  unknownLengthCount:
                    (streams?.unknownLengthCount ?? 0) + (filesHere?.unknownLengthCount ?? 0),
                },
          lastEntryAddedAt,
        },
      });
    }
  }
  const summaries = new Map<number, PlaylistSummary>();
  for (const id of playlistIds) {
    const known = cache.get(id);
    if (known !== undefined) summaries.set(id, known.summary);
  }
  return summaries;
};

/** Forgets the summaries of playlists not in [kept] (deleted ones). */
const keepSummaries = (db: LibraryDatabase, kept: ReadonlySet<number>): void => {
  const cache = summaryCache.get(readDatabaseKey(db));
  if (cache === undefined) return;
  for (const id of cache.keys()) if (!kept.has(id)) cache.delete(id);
};

/** A playlist's own image, when the owner gave it one (`db/playlistImages.ts`). */
const imageColumns = {
  imagePath: schema.playlists.imagePath,
  imageThumbPath: schema.playlists.imageThumbPath,
};

/**
 * What a playlist's artwork shows (Core's `playlistArtwork`): its own image,
 * else its mosaic of [covers].
 */
const playlistArt = (
  image: { readonly imagePath: string | null; readonly imageThumbPath: string | null },
  covers: PlaylistCovers,
): PlaylistCovers & { readonly hasImage: boolean } => {
  // Both files are set together; a row with one alone shows its mosaic.
  const own = image.imagePath !== null && image.imageThumbPath !== null;
  return {
    thumbPaths: playlistArtwork(own ? image.imageThumbPath : null, covers.thumbPaths),
    artworkPaths: playlistArtwork(own ? image.imagePath : null, covers.artworkPaths),
    hasImage: own,
  };
};

/** How long a playlist entry plays, as its kind of song keeps it; 0 when unknown. */
export const playlistEntryDurationMs = (
  entry: PlaylistEntry<{ readonly durationMs: number }>,
): number => (entry.source === "library" ? entry.track.durationMs : (entry.song.durationMs ?? 0));

/**
 * How many songs [entries] are, how long they play (one of unknown length
 * adds nothing) and how many are unavailable.
 */
function* entriesTotalsSteps(entries: readonly PlaylistEntry[]): Generator<void, PlaylistTotals> {
  let durationMs = 0;
  let unavailableCount = 0;
  let unknownLengthCount = 0;
  const stepDone = rowSteps();
  for (const entry of entries) {
    if (stepDone()) yield;
    const entryMs = playlistEntryDurationMs(entry);
    durationMs += entryMs;
    if (!(entryMs > 0)) unknownLengthCount += 1;
    if (entry.source === "unavailable") unavailableCount += 1;
  }
  return { trackCount: entries.length, durationMs, unavailableCount, unknownLengthCount };
}

/** Playlists the owner has: not deleted (tombstones). */
const livePlaylist = eq(schema.playlists.deleted, false);

/** Plays whose context is a playlist. */
const playedFromPlaylist = and(
  eq(schema.playEvents.contextType, "playlist"),
  isNotNull(schema.playEvents.contextId),
);

/**
 * When a song last started playing from each playlist (a play whose context
 * is the playlist, streamed songs' included), by playlist id, for sorting the Playlists list by Recently
 * Played (Core's `sortPlaylists`). Playlists never played from aren't in it.
 */
export const selectPlaylistsLastPlayed = (db: LibraryDatabase): Map<number, number> => {
  const { playEvents } = schema;
  const rows = db
    .select({ id: playEvents.contextId, at: sql<number>`max(${playEvents.startedAt})` })
    .from(playEvents)
    // By id, so the context's index answers alone however long the history.
    .where(and(playedFromPlaylist, sql`${playEvents.id} NOT IN (${removedPlayIds})`))
    .groupBy(playEvents.contextId)
    .all();
  const lastPlayed = new Map<number, number>();
  for (const { id, at } of rows) {
    const playlistId = Number(id);
    if (Number.isSafeInteger(playlistId)) lastPlayed.set(playlistId, at);
  }
  return lastPlayed;
};

/**
 * Each playlist's counted plays (plays whose context is the playlist,
 * streamed songs' included), with those inside the recent window that ends
 * at [now] counted apart, in playlist id order: what Core's `playlistPlays`
 * answers for the same plays, for Home's From your library (Core's
 * `fromYourLibrary`). Playlists without a counted play aren't in it; deleted
 * ones' plays are, for the caller to leave out.
 */
export const selectPlaylistPlays = (db: LibraryDatabase, now: number): PlaylistPlays[] => {
  const { playEvents } = schema;
  const recent = sql`${playEvents.startedAt} >= ${recentWindowStart(now)} AND ${playEvents.startedAt} <= ${now}`;
  // The kept counts (#1349), or summed from the plays until an upgrade seeds them.
  const rows =
    keptPlaylistPlays(db, { from: recentWindowStart(now), to: now }) ??
    db
      .select({
        contextId: playEvents.contextId,
        recentPlays: sql<number>`coalesce(sum(CASE WHEN ${playEvents.counted} AND ${recent} THEN 1 ELSE 0 END), 0)`,
        plays: sql<number>`coalesce(sum(${playEvents.counted}), 0)`,
        latestPlayAt: sql<
          number | null
        >`max(CASE WHEN ${playEvents.counted} THEN ${playEvents.startedAt} END)`,
      })
      .from(playEvents)
      .where(and(playedFromPlaylist, eq(playEvents.removed, false)))
      .groupBy(playEvents.contextId)
      .all();
  // Two spellings of one number ("7", "07") are one playlist.
  const byPlaylist = new Map<number, PlaylistPlays>();
  for (const { contextId, recentPlays, plays, latestPlayAt } of rows) {
    const id = playlistOfContextId(contextId);
    if (id === null || plays <= 0 || latestPlayAt === null) continue;
    const so = byPlaylist.get(id);
    byPlaylist.set(id, {
      id,
      recentPlays: (so?.recentPlays ?? 0) + recentPlays,
      plays: (so?.plays ?? 0) + plays,
      latestPlayAt: Math.max(so?.latestPlayAt ?? latestPlayAt, latestPlayAt),
    });
  }
  return [...byPlaylist.values()].sort((a, b) => a.id - b.id);
};

/**
 * Every playlist by name, with its artwork (its own image or its mosaic) and
 * totals; deleted ones (tombstones) aren't listed. Only the playlists that
 * changed since the last read have their mosaic and totals worked out again
 * (`playlistSummaries`).
 */
export const selectPlaylists = (db: LibraryDatabase): PlaylistRow[] => {
  countListRead();
  return playlistRows(db, livePlaylist, true).sort(
    (a, b) => compareStrings(a.sort, b.sort) || a.id - b.id,
  );
};

/**
 * The playlists [ids] as `selectPlaylists` lists them (Home's Recently
 * played), by id; deleted or gone ones are left out.
 */
export const selectPlaylistsById = (
  db: LibraryDatabase,
  ids: readonly number[],
): Map<number, PlaylistRow> =>
  ids.length === 0
    ? new Map()
    : new Map(
        playlistRows(db, and(livePlaylist, inArray(schema.playlists.id, [...ids]))!, false).map(
          (row) => [row.id, row],
        ),
      );

/**
 * The playlists [where] picks, with their artwork and totals, in no particular order. [every]
 * says they are every playlist: the summaries of the others are dropped (`keepSummaries`).
 */
const playlistRows = (db: LibraryDatabase, where: SQL, every: boolean): PlaylistRow[] => {
  const { playlists } = schema;
  const rows = db
    .select({
      id: playlists.id,
      syncId: playlists.syncId,
      name: playlists.name,
      createdAt: playlists.createdAt,
      ...imageColumns,
    })
    .from(playlists)
    .where(where)
    .all();
  const ids = rows.map((row) => row.id);
  if (every) keepSummaries(db, new Set(ids));
  // Library tracks and YT Music entries alike.
  const summaries = playlistSummaries(db, ids);
  return rows.map(({ imagePath, imageThumbPath, ...row }) => ({
    ...row,
    sort: sortKey(row.name),
    lastEntryAddedAt: summaries.get(row.id)?.lastEntryAddedAt ?? null,
    ...(summaries.get(row.id)?.totals ?? NO_SONGS),
    ...playlistArt({ imagePath, imageThumbPath }, summaries.get(row.id)?.covers ?? NO_COVERS),
  }));
};

/** Playlist [id]'s own row, counted as a page read; undefined when it's gone (or deleted). */
const playlistHead = (db: LibraryDatabase, id: number) => {
  const { playlists } = schema;
  const revision = (key: number) =>
    sql<number>`coalesce((SELECT revision FROM playlist_revisions WHERE playlist_id = ${key}), 0)`;
  countPageRead(id);
  return db
    .select({
      own: revision(id),
      library: revision(LIBRARY_REVISION),
      id: playlists.id,
      syncId: playlists.syncId,
      name: playlists.name,
      createdAt: playlists.createdAt,
      ...imageColumns,
    })
    .from(playlists)
    .where(and(eq(playlists.id, id), livePlaylist))
    .get();
};

/** A playlist with its entries in playlist order; null when it's gone (or deleted). */
export const selectPlaylist = (
  db: LibraryDatabase,
  id: number,
  scope: TrackScope = "library",
): PlaylistDetail | null => {
  const row = playlistHead(db, id);
  if (row === undefined) return null;
  const items = selectPlaylistEntries(db, id, undefined, scope);
  // As Library › Playlists counts it, and shared with it. Every Library song
  // is among the entries, as is every readable YT Music song: counted from them.
  return playlistDetail(
    db,
    row,
    items,
    scope === "library" ? finishSteps(entriesTotalsSteps(items)) : undefined,
  );
};

/**
 * Read the playlist, its entries, tracks and artwork in one snapshot. A replay maps
 * rows in steps and `playlistOpeningSteps` decodes songs in steps too (#1452).
 * The caller keeps that snapshot even if edits land before the summary is cached.
 */
export const readPlaylistOpening = (
  db: LibraryDatabase,
  id: number,
  scope: TrackScope = "library",
) => {
  const row = playlistHead(db, id);
  if (row === undefined) return null;
  const { playlistItems } = schema;
  const key = readDatabaseKey(db);
  let openedSongs = recentSongs.get(key);
  if (!openedSongs) {
    openedSongs = new Map();
    recentSongs.set(key, openedSongs);
  }
  if (scope === "library") {
    const known = summaryCache.get(key)?.get(id);
    const summary = known?.at === `${row.own}:${row.library}` ? known.summary : undefined;
    // The artwork must come from the same snapshot as the entries, even if
    // an edit lands while the steps yield. Reuse a warm mosaic as-is.
    const covers =
      summary?.covers ?? readPart(`playlist covers ${id}`, () => walkCovers(db, id) ?? NO_COVERS);
    // Keep stored text beside its entry. No second transfer keyed by id or Drizzle objects
    // to unpack again in the steps. Files retain their narrower eligibility query below.
    const query = db
      .select({
        id: playlistItems.id,
        addedAt: playlistItems.addedAt,
        addedBy: playlistItems.addedBy,
        stored: playlistItems.ytSong,
        trackId: playlistItems.trackId,
      })
      .from(playlistItems)
      .where(and(eq(playlistItems.playlistId, id), live))
      .orderBy(...IN_ORDER);
    return {
      scope,
      row,
      openedSongs,
      summary,
      covers,
      needsStreams: known?.own !== row.own,
      streamDate: known?.own === row.own ? known.streams?.addedAt : undefined,
      items: decodedValues(db, query.getSQL(), openingItem),
      tracks: decodedValues(
        db,
        playlistTrackQuery(db, id, undefined, scope).getSQL(),
        openingTrack,
      ),
    } as const;
  }
  return {
    scope,
    row,
    openedSongs,
    // File-only entries cannot supply the whole playlist's totals.
    summary: playlistSummaries(db, [id]).get(id)!,
    items: entryItems(db, id, scope).all(),
    // As stored: the steps decode only what changed since this playlist was last opened.
    songs: db
      .select({ id: playlistItems.id, stored: sql<string>`${playlistItems.ytSong}` })
      .from(playlistItems)
      .where(and(eq(playlistItems.playlistId, id), live, isNotNull(playlistItems.ytSong)))
      .all(),
    tracks: playlistTracks(db, id, undefined, scope),
  };
};

/**
 * The stored songs of the playlists opened last, by entry, with the text each was decoded from
 * (#2399): opening one again, as its screen does after the finger's rest built it or as its
 * songs change, decodes only the entries whose stored song isn't the one decoded before. Compared
 * by text, so it holds whatever wrote it, and on any database.
 */
interface OpenedSong {
  readonly stored: string;
  readonly song: StoredSong | null;
}

// SQL and JSON.parse can disagree on nonstandard input (e.g. duplicate keys).
// Only replace SQL aggregation for Wave's own encoding and obvious non-objects.
const canonicalSong = ({ stored, song }: OpenedSong): boolean =>
  typeof stored === "string" &&
  (song === null
    ? !stored.trimStart().startsWith("{")
    : Number.isSafeInteger(song.song.durationMs ?? 0) && writePlaylistEntrySong(song) === stored);
const recentSongs = new WeakMap<object, Map<number, Map<number, OpenedSong>>>();
/** Playlists whose stored songs are kept: the one shown and the one before it. */
const OPENED_KEPT = 2;

/** What `readPlaylistOpening` read. */
export type PlaylistOpening = ReturnType<typeof readPlaylistOpening>;

/** A playlist's entries as `playlistOpeningSteps` worked them out, for `finishPlaylistOpening`. */
export interface OpenedPlaylist {
  readonly row: NonNullable<PlaylistOpening>["row"];
  readonly items: PlaylistEntry[];
  readonly snapshot: OpeningSummary;
  readonly totals: PlaylistTotals | undefined;
  readonly streams?: PartSums | null;
}

/**
 * [opening]'s entries as `selectPlaylist` lists them, and their totals in the Library's scope,
 * worked out `ROWS_PER_STEP` rows a step (#1452), decoding only the stored songs that changed
 * since it was last opened (`openedSongs`). [opening] is left as it was.
 */
export function* playlistOpeningSteps(
  opening: PlaylistOpening,
): Generator<void, OpenedPlaylist | null> {
  if (opening === null) return null;
  const { row, openedSongs } = opening;
  const before = openedSongs.get(row.id);
  const decoded = new Map<number, OpenedSong>();
  let fresh = 0;
  const decodeEntry = (id: number, stored: string): OpenedSong => {
    let known = before?.get(id);
    if (known?.stored !== stored) {
      fresh++;
      known = { stored, song: readStoredSong(stored) };
    }
    decoded.set(id, known);
    return known;
  };
  function remember() {
    countDecoded(row.id, fresh);
    openedSongs.delete(row.id);
    openedSongs.set(row.id, decoded);
    if (openedSongs.size > OPENED_KEPT) openedSongs.delete(openedSongs.keys().next().value!);
  }
  const stepDone = rowSteps();
  const tracks = new Map<number, PlaylistTrack>();
  if (opening.scope === "library") {
    for (const { itemId, track } of opening.tracks) {
      if (stepDone()) yield;
      tracks.set(itemId, track);
    }
    const items: PlaylistEntry[] = [];
    let durationMs = 0,
      unavailableCount = 0,
      unknownLengthCount = 0;
    let lastAdded = opening.streamDate ?? -Infinity;
    let uncertain: [number, string][] | undefined;
    let safe = opening.needsStreams;
    let streamCount = 0,
      streamMs = 0,
      streamUnknown = 0,
      newest = -Infinity;
    for (const { itemId, addedAt, addedBy, stored, trackId } of opening.items) {
      if (stepDone()) yield;
      let body: StoredSong | { source: "library"; track: PlaylistTrack };
      if (stored === null) {
        const track = tracks.get(itemId);
        if (!track) continue;
        body = { source: "library", track };
        if (!opening.summary) lastAdded = Math.max(lastAdded, addedAt);
      } else {
        const known = decodeEntry(itemId, stored);
        // SQL gives a track reference precedence even when Core maps the stored song.
        if (!opening.summary && trackId !== null) {
          safe = false;
          if (tracks.has(itemId)) lastAdded = Math.max(lastAdded, addedAt);
        } else if (opening.needsStreams) {
          if (!canonicalSong(known)) {
            safe = false;
            (uncertain ??= []).push([addedAt, stored]);
          } else if (known.song) lastAdded = Math.max(lastAdded, addedAt);
        }
        if (!known.song) continue;
        body = known.song;
      }
      const entry =
        addedBy === null ? { itemId, addedAt, ...body } : { itemId, addedAt, addedBy, ...body };
      items.push(entry);
      if (opening.summary) continue;
      const ms = playlistEntryDurationMs(entry);
      if (safe && stored !== null) {
        streamCount++;
        newest = Math.max(newest, addedAt);
        streamMs += ms;
        if (!(ms > 0)) streamUnknown++;
      }
      durationMs += ms;
      if (!(ms > 0)) unknownLengthCount++;
      if (entry.source === "unavailable") unavailableCount++;
    }
    remember();
    if (opening.summary) return { row, items, totals: undefined, snapshot: opening.summary };
    const streams =
      !safe || !Number.isSafeInteger(streamMs)
        ? undefined
        : streamCount === 0
          ? null
          : {
              playlistId: row.id,
              trackCount: streamCount,
              durationMs: streamMs,
              unavailableCount,
              unknownLengthCount: streamUnknown,
              addedAt: newest,
            };
    const totals = { trackCount: items.length, durationMs, unavailableCount, unknownLengthCount };
    return {
      row,
      items,
      streams,
      totals,
      snapshot: {
        covers: opening.covers,
        totals,
        lastEntryAddedAt: lastAdded === -Infinity ? null : lastAdded,
        uncertain,
      },
    };
  }
  for (const { id, stored } of opening.songs) {
    if (stepDone()) yield;
    decodeEntry(id, stored);
  }
  remember();
  for (const { itemId, ...track } of opening.tracks) {
    if (stepDone()) yield;
    tracks.set(itemId, track);
  }
  const items = yield* entriesSteps(opening.items, (id) => decoded.get(id)?.song ?? null, tracks);
  return {
    row,
    items,
    totals: undefined,
    snapshot: opening.summary,
  };
}

/** [opened] as `selectPlaylist` gives it, with its summary read. */
export const finishPlaylistOpening = (
  db: LibraryDatabase,
  opened: OpenedPlaylist | null,
): PlaylistDetail | null =>
  opened === null
    ? null
    : playlistDetail(db, opened.row, opened.items, opened.totals, opened.streams, opened.snapshot);

/** Playlist [row] with [items], its entries, and its summary, with the [totals] counted from them. */
const playlistDetail = (
  db: LibraryDatabase,
  row: NonNullable<ReturnType<typeof playlistHead>>,
  items: PlaylistEntry[],
  totals: PlaylistTotals | undefined,
  streams?: PartSums | null,
  snapshot?: OpeningSummary,
): PlaylistDetail => {
  const { own, library, id } = row;
  const counted =
    totals === undefined ? undefined : { at: `${own}:${library}`, totals, streams, snapshot };
  const summary = !counted && snapshot ? snapshot : playlistSummaries(db, [id], counted).get(id);
  return playlistDetailFromSummary(row, items, summary);
};

/** Assemble only the original rows and their resolved summary, without a database read. */
export const playlistDetailFromSummary = (
  row: OpenedPlaylist["row"],
  items: PlaylistEntry[],
  summary: PlaylistSummary | undefined,
): PlaylistDetail => {
  const { imagePath, imageThumbPath, own: _own, library: _library, ...playlist } = row;
  const covers = summary?.covers ?? NO_COVERS;
  const { trackCount, durationMs, unavailableCount, unknownLengthCount } =
    summary?.totals ?? NO_SONGS;
  return {
    playlist: {
      ...playlist,
      sort: sortKey(playlist.name),
      lastEntryAddedAt: summary?.lastEntryAddedAt ?? null,
      trackCount,
      durationMs,
      unavailableCount,
      unknownLengthCount,
      ...playlistArt({ imagePath, imageThumbPath }, covers),
    },
    items,
  };
};

/** The names of the playlists the owner has, but [except]'s. */
const otherNames = (db: LibraryDatabase, except?: number): string[] => {
  const { playlists } = schema;
  return db
    .select({ name: playlists.name })
    .from(playlists)
    .where(and(livePlaylist, except === undefined ? undefined : ne(playlists.id, except)))
    .all()
    .map((row) => row.name);
};

/** Fails with the reason when Core rejects the name. */
const requireName = (name: string, others: readonly string[]): string => {
  const check = checkPlaylistName(name, others);
  if (!check.ok) throw new Error(`Playlist name rejected (${check.problem})`);
  return check.name;
};

/**
 * Creates a playlist holding [songs], Library tracks and YT Music songs in
 * the order given (Core's `checkPlaylistName` must accept the name, or it
 * fails), with an id of its own for every phone.
 */
export const createPlaylist = (
  db: LibraryDatabase,
  name: string,
  songs: readonly PlaylistSong[],
  now: number,
): PlaylistAddResult =>
  db.transaction((tx) => {
    const { playlists } = schema;
    const stored = requireName(name, otherNames(tx));
    const created = tx
      .insert(playlists)
      .values({ name: stored, createdAt: now, updatedAt: now, changedAt: now })
      .returning({ id: playlists.id })
      .get();
    const result = appendPlaylistSongs(tx, created.id, songs, now);
    ensurePlaylistTimelineBaseline(tx, created.id, now);
    return {
      playlistId: created.id,
      name: stored,
      ...result,
    };
  });

/** Renames a playlist (Core's `checkPlaylistName` must accept the name, or it fails). */
export const renamePlaylist = (db: LibraryDatabase, id: number, name: string, now: number): void =>
  db.transaction((tx) => {
    const { playlists } = schema;
    tx.update(playlists)
      .set({
        name: requireName(name, otherNames(tx, id)),
        updatedAt: now,
        ...stamped(playlists, now),
      })
      .where(and(eq(playlists.id, id), livePlaylist))
      .run();
  });

/**
 * Deletes a playlist: it and its entries stay as tombstones, which nothing lists. Returns the
 * entries that went with it, for Undo (`playlistDeletion.ts`).
 */
export const deletePlaylist = (db: LibraryDatabase, id: number, now: number): number[] =>
  db.transaction((tx) => {
    const { playlists } = schema;
    const itemIds = tombstoneEntries(tx, id, undefined, now).map(({ itemId }) => itemId);
    tx.update(playlists)
      .set({ deleted: true, updatedAt: now, ...stamped(playlists, now) })
      .where(and(eq(playlists.id, id), livePlaylist))
      .run();
    return itemIds;
  });

/** Appends the songs a playlist doesn't hold yet (Core's `planPlaylistSongs`); fails when it's gone. */
export const addToPlaylist = (
  db: LibraryDatabase,
  id: number,
  songs: readonly PlaylistSong[],
  now: number,
): PlaylistAddResult =>
  db.transaction((tx) => {
    const { playlists } = schema;
    const playlist = tx
      .select({ name: playlists.name })
      .from(playlists)
      .where(and(eq(playlists.id, id), livePlaylist))
      .get();
    if (playlist === undefined) throw new Error("The playlist no longer exists");
    ensurePlaylistTimelineBaseline(tx, id, now);
    const result = appendPlaylistSongs(tx, id, songs, now);
    if (result.added > 0)
      tx.update(playlists).set({ updatedAt: now }).where(eq(playlists.id, id)).run();
    if (result.added > 0) recordPlaylistAppend(tx, id, now, result.itemIds);
    return { playlistId: id, name: playlist.name, ...result };
  });

/** The playlist's songs removed by hand, newest removal first, those that no longer read left out. */
const removedEntries = (
  db: LibraryDatabase,
  playlistId: number,
): (PlaylistEntry & { readonly removedAt: number; readonly syncId: string })[] => {
  const { playlistItems } = schema;
  const rows = db
    .select()
    .from(playlistItems)
    .where(
      and(
        eq(playlistItems.playlistId, playlistId),
        eq(playlistItems.deleted, true),
        isNotNull(playlistItems.removedAt),
      ),
    )
    .orderBy(desc(playlistItems.removedAt), desc(playlistItems.changedAt), asc(playlistItems.id))
    .all();
  if (rows.length === 0) return [];
  const tracks = new Map(
    playlistTracks(
      db,
      playlistId,
      rows.map((r) => r.id),
      "library",
      true,
    ).map(({ itemId, ...track }) => [itemId, track]),
  );
  return rows.flatMap(
    (row): (PlaylistEntry & { readonly removedAt: number; readonly syncId: string })[] => {
      if (row.removedAt === null) return [];
      const { removedAt } = row;
      if (row.ytSong !== null) {
        const song = readPlaylistEntrySong(row.ytSong);
        return song === null ? [] : [{ ...song, itemId: row.id, syncId: row.syncId, removedAt }];
      }
      const track = tracks.get(row.id);
      return track === undefined
        ? []
        : [{ source: "library", track, itemId: row.id, syncId: row.syncId, removedAt }];
    },
  );
};

/** Manually removed songs still absent from this playlist, newest removal first (Core's `removedPlaylistSongs`). */
export const selectPlaylistRemovals = (
  db: LibraryDatabase,
  playlistId: number,
): (PlaylistEntry & { readonly removedAt: number; readonly syncId: string })[] => {
  const removed = removedEntries(db, playlistId);
  return removed.length === 0
    ? []
    : removedPlaylistSongs(selectPlaylistEntries(db, playlistId), removed);
};

/** What a playlist's long-press menu knows as it opens, without reading its entries (#1644). */
export interface PlaylistMenuFactsRow {
  /** It holds a YT Music or unsearched entry: its download entries have a reserved row. */
  readonly downloadable: boolean;
  /** It is all downloaded (`playlistAllDownloaded`): the row is Remove Downloads'. */
  readonly allDownloaded: boolean;
}

/**
 * An indexed read answers whether anything can be downloaded. Otherwise, check the
 * entries' files in one read to decide whether to offer Remove Downloads.
 */
export const selectPlaylistMenuFacts = (
  db: LibraryDatabase,
  playlistId: number,
): PlaylistMenuFactsRow => {
  const { playlistItems } = schema;
  const streamed = db
    .select({ id: playlistItems.id })
    .from(playlistItems)
    .where(
      and(
        eq(playlistItems.playlistId, playlistId),
        live,
        isNotNull(playlistItems.ytSong),
        sql`NOT ${storedUnavailable}`,
      ),
    )
    .limit(1)
    .get();
  return {
    downloadable: streamed !== undefined,
    allDownloaded: streamed === undefined && playlistAllDownloaded(db, playlistId),
  };
};

/**
 * Every playlist's menu facts at once (#2252), for a list that publishes each playlist's whole
 * menu ahead of a hold: one grouped read for what each could download, one for those all
 * downloaded. Playlists with neither fact are left out.
 */
export const selectPlaylistsMenuFacts = (
  db: LibraryDatabase,
): ReadonlyMap<number, PlaylistMenuFactsRow> => {
  const { playlistItems } = schema;
  const downloadable = db
    .selectDistinct({ playlistId: playlistItems.playlistId })
    .from(playlistItems)
    .where(and(live, isNotNull(playlistItems.ytSong), sql`NOT ${storedUnavailable}`))
    .all()
    .map((row) => row.playlistId);
  const facts = new Map<number, PlaylistMenuFactsRow>();
  const none = { downloadable: false, allDownloaded: false };
  for (const id of downloadable) facts.set(id, { ...none, downloadable: true });
  for (const id of selectAllDownloadedPlaylists(db))
    facts.set(id, { ...none, allDownloaded: true });
  return facts;
};

/** Brings back a visible Timeline song using the order retained by its tombstone. */
export const restoreRemovedPlaylistItem = (
  db: LibraryDatabase,
  playlistId: number,
  itemId: number,
  now: number,
): void =>
  db.transaction((tx) => {
    if (!selectPlaylistRemovals(tx, playlistId).some((entry) => entry.itemId === itemId)) return;
    const { playlistItems } = schema;
    const row = tx.select().from(playlistItems).where(eq(playlistItems.id, itemId)).get();
    if (row === undefined) return;
    const before = snapshotPlaylistTimeline(tx, playlistId);
    // Removed rows keep their order keys, so they still show who was beside the song.
    const rows = tx
      .select({
        itemId: playlistItems.id,
        orderKey: playlistItems.orderKey,
        addedAt: playlistItems.addedAt,
        deleted: playlistItems.deleted,
        removedAt: playlistItems.removedAt,
        changedAt: playlistItems.changedAt,
      })
      .from(playlistItems)
      .where(eq(playlistItems.playlistId, playlistId))
      .orderBy(...IN_ORDER)
      .all();
    const index = removalRestoreIndex(
      rows.map((entry) => ({
        itemId: entry.itemId,
        addedAt: entry.addedAt,
        goneAt: entry.deleted ? (entry.removedAt ?? entry.changedAt) : null,
      })),
      itemId,
      row.removedAt ?? 0,
    );
    const entries = orderedEntries(tx, playlistId);
    // A song since keyed alike would share its place; it takes a key of its own then.
    if (index === null || entries.some((entry) => entry.orderKey === row.orderKey)) {
      const { keys, rekeyed } = placeEntries(entries, index ?? entries.length, 1);
      rekey(tx, rekeyed, now);
      tx.update(playlistItems)
        .set({ orderKey: keys[0] ?? "" })
        .where(eq(playlistItems.id, itemId))
        .run();
    }
    restorePlaylistItems(
      tx,
      { playlistId, retainedItemIds: [], entries: [{ itemId, changedAt: row.changedAt }] },
      now,
      false,
    );
    recordPlaylistTimelineAction(tx, playlistId, now, before, "recover");
  });

/** Recovers a checked selection from one saved version while preserving surviving neighbour order. */
export const recoverPlaylistTimelineSongs = (
  db: LibraryDatabase,
  playlistId: number,
  actionId: string,
  side: "before" | "after",
  selectedEntryIds: readonly string[],
  expectedCurrentEntryIds: readonly string[],
  now: number,
): boolean =>
  db.transaction((tx) => {
    const { playlistItems, playlists } = schema;
    const version = selectPlaylistTimelineVersion(tx, playlistId, actionId, side);
    if (version === undefined || selectedEntryIds.length === 0) return false;
    const current = selectPlaylistEntries(tx, playlistId);
    const currentSnapshot = snapshotPlaylistTimeline(tx, playlistId, current);
    const desired = planPlaylistTimelineRecovery(
      currentSnapshot,
      version,
      selectedEntryIds,
      expectedCurrentEntryIds,
    );
    if (desired === null) return false;
    const rows = selectedEntryIds.map((syncId) =>
      tx
        .select({
          id: playlistItems.id,
          changedAt: playlistItems.changedAt,
          trackId: playlistItems.trackId,
          ytSong: playlistItems.ytSong,
        })
        .from(playlistItems)
        .where(
          and(
            eq(playlistItems.playlistId, playlistId),
            eq(playlistItems.syncId, syncId),
            eq(playlistItems.deleted, true),
            isNotNull(playlistItems.removedAt),
          ),
        )
        .get(),
    );
    if (rows.some((row) => row === undefined)) return false;
    const held: PlaylistSong[] = current.map((entry) =>
      entry.source === "library" ? { source: "library", trackId: entry.track.id } : entry,
    );
    for (const row of rows) {
      const song = removedSong(playlistId, row!);
      if (song === null || planPlaylistSongs(held, [song]).add.length === 0) return false;
      held.push(song);
    }
    restorePlaylistItems(
      tx,
      {
        playlistId,
        retainedItemIds: [],
        entries: rows.map((row) => ({ itemId: row!.id, changedAt: row!.changedAt })),
      },
      now,
      false,
    );
    const liveIds = new Map(
      tx
        .select({ id: playlistItems.id, syncId: playlistItems.syncId })
        .from(playlistItems)
        .where(and(eq(playlistItems.playlistId, playlistId), live))
        .all()
        .map((row) => [row.syncId, row.id]),
    );
    if (selectedEntryIds.some((id) => !liveIds.has(id))) return false;
    const { keys } = placeEntries([], 0, desired.length);
    desired.forEach((song, index) => {
      const id = liveIds.get(song.id);
      if (id !== undefined)
        tx.update(playlistItems)
          .set({ orderKey: keys[index] ?? "", ...stamped(playlistItems, now) })
          .where(eq(playlistItems.id, id))
          .run();
    });
    tx.update(playlists).set({ updatedAt: now }).where(eq(playlists.id, playlistId)).run();
    recordPlaylistTimelineAction(tx, playlistId, now, currentSnapshot, "recover");
    return true;
  });

/** Creates a new editable playlist from one complete historical version; it never writes to the source. */
export const createPlaylistFromTimelineVersion = (
  db: LibraryDatabase,
  sourcePlaylistId: number,
  actionId: string,
  side: "before" | "after",
  name: string,
  now: number,
): PlaylistAddResult =>
  db.transaction((tx) => {
    const version = selectPlaylistTimelineVersion(tx, sourcePlaylistId, actionId, side);
    if (version === undefined) throw new Error("That playlist version is no longer available");
    const songs: PlaylistSong[] = version.songs.flatMap((song): PlaylistSong[] => {
      const row = tx
        .select({ trackId: schema.playlistItems.trackId, ytSong: schema.playlistItems.ytSong })
        .from(schema.playlistItems)
        .where(
          and(
            eq(schema.playlistItems.playlistId, sourcePlaylistId),
            eq(schema.playlistItems.syncId, song.id),
          ),
        )
        .get();
      if (row?.trackId !== null && row?.trackId !== undefined)
        return [{ source: "library", trackId: row.trackId }];
      if (row?.ytSong !== null && row?.ytSong !== undefined) {
        const stored = decode(sourcePlaylistId, row.ytSong);
        return stored === null ? [] : [stored];
      }
      if (song.source === "unsearched" && song.storedSong !== undefined)
        return [
          {
            source: "unsearched",
            song: song.storedSong as Extract<
              PlaylistSong,
              { readonly source: "unsearched" }
            >["song"],
          },
        ];
      if (song.source === "unavailable" && song.storedSong !== undefined)
        return [
          {
            source: "unavailable",
            song: song.storedSong as Extract<
              PlaylistSong,
              { readonly source: "unavailable" }
            >["song"],
          },
        ];
      return [];
    });
    if (songs.length !== version.songs.length)
      throw new Error("Some songs in that playlist version are no longer available to copy");
    return createPlaylist(tx, name, songs, now);
  });

/** How many of the songs Add to Playlist checks per statement: every selection is checked, in batches. */
const PRESENCE_BATCH = 1_000;

/**
 * Add to Playlist's marks: how many of [songs] (Core's `playlistPresence`) each
 * live playlist already holds, by the same rule adding skips by (`heldAmong`,
 * `playlistSongKey`). One statement per kind of song and batch, across every
 * playlist at once, so a 2,000-song artist and many playlists stay a handful of
 * indexed reads. Playlists holding none are left out.
 */
export const selectPlaylistPresence = (
  db: LibraryDatabase,
  songs: readonly PlaylistSong[],
): Map<number, PlaylistPresence> => {
  if (songs.length === 0) return new Map();
  const { playlistItems, playlists } = schema;
  const trackIds = new Set<number>();
  const videoIds = new Set<string>();
  const unavailableTitles = new Set<string>();
  const unsearchedTitles = new Set<string>();
  for (const song of songs) {
    if (song.source === "library") trackIds.add(song.trackId);
    else if (song.source === "stream") videoIds.add(song.song.videoId);
    else if (song.source === "unsearched") unsearchedTitles.add(song.song.title);
    else unavailableTitles.add(song.song.title);
  }
  const held = new Map<number, string[]>();
  const hold = (playlistId: number, key: string): void => {
    const keys = held.get(playlistId);
    if (keys === undefined) held.set(playlistId, [key]);
    else keys.push(key);
  };
  const inLivePlaylist = and(
    live,
    sql`+${playlistItems.playlistId} IN (SELECT ${playlists.id} FROM ${playlists} WHERE ${livePlaylist})`,
  );
  // One bound value per batch (a JSON list), so a batch may be larger than `chunks`' default.
  const batches = <T>(values: ReadonlySet<T>): T[][] => chunks([...values], PRESENCE_BATCH);
  // Library songs are counted where they're stored, a row per playlist (#2415): an artist's
  // 2,000 songs in 60 playlists read back 60 rows, not every entry's key.
  const counted = new Map<number, number>();
  for (const batch of batches(trackIds)) {
    const rows = db
      .select({
        playlistId: playlistItems.playlistId,
        held: sql<number>`count(DISTINCT ${playlistItems.trackId})`,
      })
      .from(playlistItems)
      .where(and(inLivePlaylist, sql`${playlistItems.trackId} IN ${jsonList(batch)}`))
      .groupBy(playlistItems.playlistId)
      .all();
    // Batches hold different songs, so their counts add up.
    for (const { playlistId, held } of rows) {
      counted.set(playlistId, (counted.get(playlistId) ?? 0) + held);
    }
  }
  const storedSongs = (where: SQL | undefined): void => {
    const rows = db
      .select({
        playlistId: playlistItems.playlistId,
        ytSong: sql<string>`${playlistItems.ytSong}`,
      })
      .from(playlistItems)
      .where(and(inLivePlaylist, where))
      .all();
    for (const { playlistId, ytSong } of rows) {
      const song = decode(playlistId, ytSong);
      if (song !== null) hold(playlistId, playlistSongKey(song));
    }
  };
  for (const batch of batches(videoIds)) {
    storedSongs(and(isNotNull(playlistItems.ytSong), sql`${storedVideoId} IN ${jsonList(batch)}`));
  }
  for (const batch of batches(unavailableTitles)) {
    storedSongs(sql`${storedUnavailableTitle} IN ${jsonList(batch)}`);
  }
  for (const batch of batches(unsearchedTitles)) {
    storedSongs(sql`${storedUnsearchedTitle} IN ${jsonList(batch)}`);
  }
  return playlistPresence(songs.map(playlistSongKey), held, counted);
};

/** Resolves a historical version to playable playlist entries, including retained removed tracks. */
export const selectPlaylistTimelinePlaybackEntries = (
  db: LibraryDatabase,
  playlistId: number,
  songs: readonly {
    readonly id: string;
    readonly title: string;
    readonly artists: readonly string[];
    readonly album?: string | null;
    readonly artworkUri?: string | null;
    readonly source?: string;
    readonly storedSong?: unknown;
  }[],
): PlaylistEntry[] =>
  songs.flatMap((song): PlaylistEntry[] => {
    const item = db
      .select({
        id: schema.playlistItems.id,
        deleted: schema.playlistItems.deleted,
        trackId: schema.playlistItems.trackId,
        ytSong: schema.playlistItems.ytSong,
      })
      .from(schema.playlistItems)
      .where(
        and(
          eq(schema.playlistItems.playlistId, playlistId),
          eq(schema.playlistItems.syncId, song.id),
        ),
      )
      .get();
    if (item?.trackId !== null && item?.trackId !== undefined) {
      const track = playlistTracks(db, playlistId, [item.id], "library", item.deleted)[0];
      if (track !== undefined) {
        const { itemId, ...row } = track;
        return [{ source: "library", itemId, track: row }];
      }
    }
    const stored =
      item?.ytSong === null || item?.ytSong === undefined
        ? song.storedSong === undefined
          ? null
          : readPlaylistEntrySong(JSON.stringify(song.storedSong))
        : decode(playlistId, item.ytSong);
    if (stored !== null && stored !== undefined) return [{ ...stored, itemId: item?.id ?? -1 }];
    return [
      {
        source: "unavailable",
        itemId: item?.id ?? -1,
        song: {
          title: song.title,
          artists: [...song.artists],
          album: song.album ?? null,
          durationMs: null,
          artworkUrl: song.artworkUri ?? null,
          reason: "notFound",
        },
      },
    ];
  });
