/**
 * The Library store's side of syncing with the Wave account (docs/spec.md,
 * "Wave account and sync"): which account the Library is joined with, the
 * rows changed here that wait to go up (as the service's rows, local ids
 * translated to recording keys and sync ids), and the rows that come down
 * applied by Core's merge rules (recording keys translated to the phone's
 * Tracks). Rows it can't place yet wait in `sync_pending`. Kept free of Expo
 * so the store tests run it against a real SQLite (`testDatabase.ts`).
 */
import {
  EMPTY_SYNC_TABLES,
  UNKNOWN_ALBUM,
  finishSteps,
  accountTrackIds,
  collaborativeEntryMatcher,
  creditSplitter,
  creditSplitterSteps,
  pullPagePieces,
  libraryEntryFields,
  writePlaylistEntrySong as writeEntrySong,
  type CollaborativeEntryMatch,
  type YtAlbumSong,
  type CollaborativeLibraryEntry,
  type EntryTrack,
  duplicatePlaylistEntries,
  leavingSongEntry,
  mergePlaylistEntries,
  mergeRows,
  parseTrackId,
  planSongSync,
  playlistEntrySong,
  readPlaylistEntrySong,
  recordingKeyAlias,
  recordingMatchTitle,
  settleMarks,
  starLeftId,
  starWireId,
  songsLeaving,
  RETIRED_PREFERENCES,
  syncsPreference,
  type AccountSongState,
  type PhoneSong,
  type SyncDislike,
  type SyncDismissedSuggestion,
  type SyncFavorite,
  type SyncFollow,
  type SyncLook,
  type SyncPlayRemoval,
  type SyncPlayRow,
  type SyncPlaylist,
  type SyncPlaylistEntry,
  type SyncPreference,
  type PlaySnapshot,
  type SyncPullPage,
  type SyncEntryRow,
  type SyncRow,
  type SyncSong,
  type SyncSongFields,
  type SyncTables,
  UNKNOWN_SONG_TITLE,
  writePlaylistEntrySong,
} from "@wave/core";
import {
  and,
  asc,
  eq,
  exists,
  getTableColumns,
  gt,
  inArray,
  isNotNull,
  isNull,
  like,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import { selectSharedSongFiles } from "./accountSongFiles.ts";
import { chunks } from "./chunks.ts";
import { dropMemberPlaylists } from "./collaborations.ts";
import { selectStarredDislikes } from "./dislikes.ts";
import type { LibraryDatabase } from "./database.ts";
import { isHeld, notHeld, releaseHeld } from "./heldDeletes.ts";
import { leavingSong, leavingSongColumns, stayingTracks } from "./leavingSong.ts";
import {
  linkFavoriteSong,
  selectFavoriteWithoutFile,
  selectStarredSong,
} from "./favoritesWithoutFile.ts";
import { storedMatchTitle } from "./playlistMatchTitles.ts";
import { isRemovedPlay } from "./playRemovals.ts";
import * as schema from "./schema.ts";
import { oweSongList } from "./songListRevision.ts";
import { songOfTrack } from "./songs.ts";
import {
  dropLiveStarRemovals,
  removeAccountStar,
  resendStars,
  songFavoriteId,
  songOfFavoriteId,
  readStarFileKey,
  starAlias,
  starFileKey,
  starFiled,
} from "./stars.ts";
import { STREAM_IMPORT_PREFIX } from "./streamedCounter.ts";
import { selectPhoneId, selectTrackIdentities, stamped, stampedOnItsOwn } from "./sync.ts";
import { hasFile, trackQuery } from "./tracks.ts";

// --- The account the Library is joined with ---------------------------------

const state = (db: LibraryDatabase) =>
  db.select().from(schema.syncState).where(eq(schema.syncState.id, 1)).get() ?? {
    account: null,
    cursor: null,
  };

/**
 * Joins the Library with [account] unless it's joined with it already;
 * true when it joined anew (the first sign-in, a sign-in after signing out,
 * or another account). Joining starts from nothing on the account's side
 * (the whole account is pulled again, what the phone knew of another
 * account's songs goes) and sends every playlist, entry, star, preference
 * play, removed play, follow, hidden release, notified show, dismissed follow
 * suggestion, dislike and saved Look up again: the two Libraries are joined, never replaced.
 */
export const joinAccount = (db: LibraryDatabase, account: string): boolean => {
  if (state(db).account === account) return false;
  const { syncState, playlists, playlistItems, songStars, preferenceChanges, playEvents } = schema;
  const { follows, hiddenFollowReleases, notifiedFollowShows, dismissedFollowSuggestions } = schema;
  db.transaction((tx) => {
    // Another account's collaborative playlists aren't this one's to join.
    dropMemberPlaylists(tx);
    tx.insert(syncState)
      .values({ id: 1, account, cursor: null })
      .onConflictDoUpdate({ target: syncState.id, set: { account, cursor: null } })
      .run();
    for (const table of [
      playlists,
      playlistItems,
      songStars,
      preferenceChanges,
      schema.playRemovals,
      playEvents,
      follows,
      hiddenFollowReleases,
      notifiedFollowShows,
      dismissedFollowSuggestions,
      schema.dislikes,
      schema.lookChanges,
    ]) {
      tx.update(table).set({ pushed: false }).where(eq(table.pushed, true)).run();
    }
    // The account joined has none of this phone's Looks published yet.
    tx.update(schema.lookChanges)
      .set({ published: false })
      .where(eq(schema.lookChanges.published, true))
      .run();
    tx.delete(schema.accountSongs).run();
    tx.delete(schema.syncPending).run();
    tx.delete(schema.syncRemovals).run();
    oweSongList(tx);
  });
  return true;
};

/**
 * Leaves the account (signed out): the next sign-in joins anew. The Library stays as it is,
 * but for the collaborative playlists the account doesn't own, which the next sign-in's
 * pull brings back.
 */
export const leaveAccount = (db: LibraryDatabase): void => {
  db.transaction((tx) => {
    dropMemberPlaylists(tx);
    tx.update(schema.syncState).set({ account: null, cursor: null }).run();
  });
};

/** The account the Library is joined with, if any. */
export const selectJoinedAccount = (db: LibraryDatabase): string | null => state(db).account;

/** The cursor of the last page pulled (null: pull everything). */
export const selectSyncCursor = (db: LibraryDatabase): string | null => state(db).cursor;

// --- Translating keys to Tracks ----------------------------------------------

/**
 * Which of the phone's Tracks each recording key is (Core's
 * `accountTrackIds`): the account song's length breaks a tie between Tracks
 * with one key. Given [keys], it reads only the Tracks with those keys.
 */
export const selectAccountTrackIds = (
  db: LibraryDatabase,
  keys?: readonly string[],
): Map<string, number> => {
  const tracks = keys === undefined ? selectTrackIdentities(db) : selectKeyedTracks(db, keys);
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const track of tracks) {
    if (track.recordingKey === null) continue;
    if (seen.has(track.recordingKey)) shared.add(track.recordingKey);
    seen.add(track.recordingKey);
  }
  const { accountSongs } = schema;
  const lengths = chunks([...shared]).flatMap((keys) =>
    db
      .select({
        recordingKey: accountSongs.recordingKey,
        durationMs: sql<number>`json_extract(${accountSongs.song}, '$.durationMs')`,
      })
      .from(accountSongs)
      .where(and(inArray(accountSongs.recordingKey, keys), isNotNull(accountSongs.song)))
      .all(),
  );
  return accountTrackIds(tracks, lengths);
};

/** The Tracks with the recording keys [keys], as `selectTrackIdentities` reads them. */
const selectKeyedTracks = (db: LibraryDatabase, keys: readonly string[]) => {
  const { tracks } = schema;
  return chunks([...new Set(keys)])
    .flatMap((some) =>
      db
        .select({
          id: tracks.id,
          recordingKey: tracks.recordingKey,
          durationMs: tracks.durationMs,
        })
        .from(tracks)
        .where(inArray(tracks.recordingKey, some))
        .all(),
    )
    .sort((a, b) => a.id - b.id);
};

// --- What goes up ------------------------------------------------------------

// Covers are caches on each phone. Only remote references travel to the account.
const remoteCover = (value: string | null | undefined): string | null =>
  value !== null && value !== undefined && /^https?:\/\//i.test(value) ? value : null;

const wireSnapshot = (snapshot: PlaySnapshot | null): PlaySnapshot | null =>
  snapshot === null
    ? null
    : {
        title: snapshot.title,
        artist: snapshot.artist,
        album: snapshot.album,
        artworkPath: remoteCover(snapshot.artworkUrl) ?? remoteCover(snapshot.artworkPath),
        thumbPath: remoteCover(snapshot.thumbPath) ?? remoteCover(snapshot.artworkUrl),
      };

/** A local row a pushed row was read from, and the change it had then. */
export type PushMark =
  | { readonly table: "songs"; readonly key: string; readonly changedAt: number }
  | { readonly table: "playlists" | "entries"; readonly id: number; readonly changedAt: number }
  | {
      readonly table: "stars";
      readonly songId: number;
      readonly changedAt: number;
      /** The id it went up under (Core's `starWireId`). */
      readonly syncId: string;
    }
  | {
      readonly table:
        | "preferences"
        | "follows"
        | "hiddenReleases"
        | "notifiedShows"
        | "dismissedSuggestions"
        | "playRemovals"
        | "dislikes";
      readonly key: string;
      readonly changedAt: number;
    }
  | {
      readonly table: "looks";
      readonly key: string;
      readonly changedAt: number;
      /** Whether the pushed Look is published. */
      readonly published: boolean;
      /** Whether the account had it published before this push (`lookChanges.published`). */
      readonly publishedOnAccount: boolean;
    }
  | { readonly table: "plays"; readonly id: number }
  | {
      readonly table: "removals";
      readonly kind: RemovalKind;
      readonly id: string;
      readonly changedAt: number;
    };

/** The tables whose removals can outlive their rows (`sync_removals`). */
type RemovalKind = "favorites" | "playlistEntries";

/** Rows that wait to go up, as the service takes them, and where each came from. */
export interface UnpushedRows {
  readonly rows: SyncTables;
  /** The local rows behind each pushed row, by `<table>:<id>` (`markPushed` takes them). */
  readonly marks: ReadonlyMap<string, readonly PushMark[]>;
}

/** The key `UnpushedRows.marks` files a pushed row under. */
export const pushMarkKey = (table: keyof SyncTables, id: string): string => `${table}:${id}`;

/** A saved Look's fields as the app keeps it (Core's `SyncLook` without its stamp). */
export interface SyncLookFields {
  readonly name: string;
  readonly snapshot: string;
  readonly published: boolean;
  readonly updatedAt: number;
}

/** A saved Look as the app keeps it, by id (null: gone), for a push to read. */
export type LookFieldsReader = (id: string) => SyncLookFields | null;

const stamp = (row: {
  readonly changedAt: number;
  readonly phoneId: string;
  readonly deleted: boolean;
}) => ({ changedAt: row.changedAt, phoneId: row.phoneId, deleted: row.deleted });

/** A song's fields as stored in `account_songs`, or null for a tombstone. */
const storedSong = (row: SyncSong): string | null => {
  if (row.deleted) return null;
  const { id: _id, changedAt: _at, phoneId: _phone, deleted: _deleted, ...fields } = row;
  return JSON.stringify(fields);
};

const songRow = (row: {
  readonly recordingKey: string;
  readonly song: string | null;
  readonly changedAt: number;
  readonly phoneId: string;
  readonly deleted: boolean;
}): SyncSong =>
  row.deleted || row.song === null
    ? { id: row.recordingKey, ...stamp(row), deleted: true }
    : {
        id: row.recordingKey,
        ...stamp(row),
        deleted: false,
        ...(JSON.parse(row.song) as SyncSongFields),
      };

/**
 * What an entry of a Track whose song the account removed (Remove from
 * Library, Delete on another phone) goes up as: the entry a song leaving the
 * Library becomes (Core's `leavingSongEntry`), as `yt_song` stores it, so
 * the other phones keep it in place instead of waiting for a song that
 * won't come. This phone keeps its file's song there. Null for any other
 * entry, which goes up as it is.
 */
const leftSong = (row: {
  readonly songId: string | null;
  readonly songGone: boolean | null;
  readonly videoId: string | null;
  readonly title: string | null;
  readonly artist: string | null;
  readonly artists: string | null;
  readonly album: string | null;
  readonly durationMs: number | null;
  readonly explicit: string | null;
}): string | null => {
  if (row.songId === null || row.songGone !== true || row.title === null || row.artist === null)
    return null;
  return writePlaylistEntrySong(
    leavingSongEntry(leavingSong({ ...row, title: row.title, artist: row.artist })),
  );
};

/** Files a pushed row under its table and id (`UnpushedRows.marks`). */
type Mark = (table: keyof SyncTables, id: string, from: PushMark) => void;

const marker = () => {
  const marks = new Map<string, PushMark[]>();
  const mark: Mark = (table, id, from) => {
    const key = pushMarkKey(table, id);
    const held = marks.get(key);
    if (held === undefined) marks.set(key, [from]);
    else held.push(from);
  };
  return { marks, mark };
};

/**
 * Whether the playlist [syncId] names isn't a collaborative playlist of another account:
 * those sync through the collaboration routes (`selectUnpushedPlaylist`), never the
 * account's own push.
 */
const notMemberPlaylist = (syncId: typeof schema.playlists.syncId) =>
  sql`${syncId} NOT IN (SELECT ${schema.collaborations.playlistSyncId} FROM ${schema.collaborations}
    WHERE ${schema.collaborations.owned} = 0)`;

const playlistRow = (row: typeof schema.playlists.$inferSelect, mark: Mark): SyncPlaylist => {
  mark("playlists", row.syncId, { table: "playlists", id: row.id, changedAt: row.changedAt });
  return row.deleted
    ? { id: row.syncId, ...stamp(row), deleted: true }
    : {
        id: row.syncId,
        ...stamp(row),
        deleted: false,
        name: row.name,
        createdAt: row.createdAt,
      };
};

/** A collaborative playlist's Library entry as stored (`playlist_items.library_entry`). */
const readLibraryEntry = (stored: string | null): CollaborativeLibraryEntry | null => {
  if (stored === null) return null;
  try {
    return JSON.parse(stored) as CollaborativeLibraryEntry;
  } catch {
    return null;
  }
};

/**
 * Up to [limit] entries changed here that the account doesn't have yet, of the playlists
 * [where] takes, as the service's rows. A Library entry of a collaborative playlist carries
 * its song's own fields (Core's `libraryEntryFields`), or goes up as it came when another
 * member added it.
 */
const unpushedEntries = (
  db: LibraryDatabase,
  where: ReturnType<typeof sql>,
  limit: number,
  mark: Mark,
  after = 0,
): SyncPlaylistEntry[] => {
  const { accountSongs, albums, playlists, playlistItems, tracks, collaborations } = schema;
  return db
    .select({
      id: playlistItems.id,
      syncId: playlistItems.syncId,
      playlistId: playlists.syncId,
      orderKey: playlistItems.orderKey,
      songId: tracks.recordingKey,
      ytSong: playlistItems.ytSong,
      removedAt: playlistItems.removedAt,
      restoredAt: playlistItems.restoredAt,
      addedAt: playlistItems.addedAt,
      changedAt: playlistItems.changedAt,
      phoneId: playlistItems.phoneId,
      deleted: playlistItems.deleted,
      libraryEntry: playlistItems.libraryEntry,
      collaborative: sql<number | null>`${collaborations.playlistSyncId} IS NOT NULL`,
      // The account removed the Track's song: what it goes up as instead (`leftSong`).
      songGone: accountSongs.deleted,
      ...leavingSongColumns,
    })
    .from(playlistItems)
    .innerJoin(playlists, eq(playlistItems.playlistId, playlists.id))
    .leftJoin(tracks, eq(playlistItems.trackId, tracks.id))
    .leftJoin(albums, eq(tracks.albumId, albums.id))
    .leftJoin(accountSongs, eq(accountSongs.recordingKey, tracks.recordingKey))
    .leftJoin(collaborations, eq(collaborations.playlistSyncId, playlists.syncId))
    .where(and(waiting.entries(where), gt(playlistItems.id, after)))
    .orderBy(asc(playlistItems.id))
    .limit(limit)
    .all()
    .map((row): SyncPlaylistEntry => {
      mark("playlistEntries", row.syncId, {
        table: "entries",
        id: row.id,
        changedAt: row.changedAt,
      });
      const kept = row.collaborative === 1 ? readLibraryEntry(row.libraryEntry) : null;
      const left = kept === null ? leftSong(row) : null;
      const songId = kept?.songId ?? (left === null ? row.songId : null);
      const song =
        kept !== null
          ? {
              title: kept.title,
              credit: kept.credit,
              album: kept.album,
              durationMs: kept.durationMs,
              videoId: kept.videoId,
            }
          : row.collaborative === 1 && songId !== null && row.title !== null
            ? libraryEntryFields({
                recordingKey: songId,
                title: row.title,
                artist: row.artist ?? "",
                album: row.album,
                durationMs: row.durationMs ?? 0,
                videoId: row.videoId,
              })
            : {};
      const fields = {
        id: row.syncId,
        ...stamp(row),
        playlistId: row.playlistId,
        orderKey: row.orderKey,
        songId,
        ytSong: songId === null ? (left ?? row.ytSong) : null,
        addedAt: row.addedAt,
        restoredAt: row.restoredAt,
        ...song,
      };
      if (!row.deleted) return { ...fields, deleted: false, removedAt: null };
      return row.removedAt === null
        ? { id: row.syncId, ...stamp(row), deleted: true }
        : { ...fields, deleted: true, removedAt: row.removedAt };
    });
};

/**
 * What a member's push of the collaborative playlist [playlistSyncId] sends: its row and
 * up to [limit] of its entries changed here, as `selectUnpushed` reads them; every other
 * table empty.
 */
export const selectUnpushedPlaylist = (
  db: LibraryDatabase,
  playlistSyncId: string,
  limit: number,
): UnpushedRows => {
  const { playlists } = schema;
  const { marks, mark } = marker();
  const playlistRows = db
    .select()
    .from(playlists)
    .where(and(eq(playlists.pushed, false), eq(playlists.syncId, playlistSyncId)))
    .all()
    .map((row) => playlistRow(row, mark));
  return {
    rows: {
      ...EMPTY_SYNC_TABLES,
      playlists: playlistRows,
      playlistEntries: unpushedEntries(
        db,
        sql`${playlists.syncId} = ${playlistSyncId}`,
        limit,
        mark,
      ),
    },
    marks,
  };
};

/**
 * Up to [limit] rows of each table that changed here and aren't on the
 * account yet, as the service's rows: songs by recording key, entries,
 * stars and plays pointing at recording keys, preferences with the value
 * [preferenceValue] gives, follows by their name key, dislikes by recording
 * key or, for a YT Music song, as they're kept, saved Looks as [look] gives them (none
 * without it). A star or a dislike of two
 * Tracks with one key goes up once, the later change. The play going on now
 * waits until it ends, and removed plays wait while the service doesn't take them
 * ([takesPlayRemovals], Core's `SyncPullPage`).
 */
export const selectUnpushed = (
  db: LibraryDatabase,
  limit: number,
  preferenceValue: (key: string) => string | null,
  look: LookFieldsReader | null = null,
  takesPlayRemovals = true,
): UnpushedRows =>
  finishSteps(selectUnpushedSteps(db, limit, preferenceValue, look, takesPlayRemovals));

/**
 * Which rows of a table wait to go up, for the tables where some that aren't `pushed` don't:
 * the push's read (`selectUnpushedSteps`) and the check before it (`hasUnpushed`) share each.
 */
const waiting = {
  /** The account's own playlists, but one whose deletion is held. */
  playlists: () =>
    and(
      eq(schema.playlists.pushed, false),
      notMemberPlaylist(schema.playlists.syncId),
      notHeld(schema.playlists.id),
    ),
  /** Those playlists' entries. A Track not keyed yet can't be named to the account: its entry waits. */
  entries: (ofPlaylist: SQL = ownPlaylist()) =>
    and(
      eq(schema.playlistItems.pushed, false),
      ofPlaylist,
      or(
        isNull(schema.playlistItems.trackId),
        isNotNull(schema.tracks.recordingKey),
        isNotNull(schema.playlistItems.libraryEntry),
      ),
    ),
  /** Retired stamps stay stored, and never go up. */
  preferences: () =>
    and(
      eq(schema.preferenceChanges.pushed, false),
      notInArray(schema.preferenceChanges.key, [...RETIRED_PREFERENCES]),
    ),
  /** The play going on goes up once it ends, and one with no id or key can't be named. */
  plays: () =>
    and(
      eq(schema.playEvents.pushed, false),
      eq(schema.playEvents.ongoing, false),
      isNotNull(schema.playEvents.syncId),
      isNotNull(schema.playEvents.recordingKey),
    ),
  /**
   * A Library song's dislike is named by its Track's recording key: one whose Track is gone or
   * not keyed yet waits. A YT Music song's goes up as it's kept.
   */
  dislikes: () =>
    and(
      eq(schema.dislikes.pushed, false),
      or(like(schema.dislikes.songKey, YT_DISLIKES), isNotNull(schema.tracks.recordingKey)),
    ),
};

/** An entry's playlist goes up with the account's push. */
const ownPlaylist = (): SQL =>
  sql`${notMemberPlaylist(schema.playlists.syncId)} AND ${notHeld(schema.playlists.id)}`;

/**
 * Whether `selectUnpushed` would read any row, in one indexed read: when it wouldn't, a push
 * needn't read its tables one by one. Saved Looks are asked for only when one waits.
 */
export const hasUnpushed = (
  db: LibraryDatabase,
  look: LookFieldsReader | null,
  takesPlayRemovals: boolean,
): boolean => {
  const { playlists, playlistItems, tracks, preferenceChanges, playEvents, dislikes } = schema;
  const one = { one: sql`1` };
  const rows = [
    ...[
      schema.accountSongs,
      schema.songStars,
      schema.follows,
      schema.hiddenFollowReleases,
      schema.notifiedFollowShows,
      schema.dismissedFollowSuggestions,
      ...(takesPlayRemovals ? [schema.playRemovals] : []),
    ].map((table) => db.select(one).from(table).where(eq(table.pushed, false))),
    db.select(one).from(schema.syncRemovals),
    db.select(one).from(playlists).where(waiting.playlists()),
    db
      .select(one)
      .from(playlistItems)
      .innerJoin(playlists, eq(playlistItems.playlistId, playlists.id))
      .leftJoin(tracks, eq(playlistItems.trackId, tracks.id))
      .where(waiting.entries()),
    db.select(one).from(preferenceChanges).where(waiting.preferences()),
    db.select(one).from(playEvents).where(waiting.plays()),
    db.select(one).from(dislikes).leftJoin(tracks, libraryDislike).where(waiting.dislikes()),
  ];
  const looks = db.select(one).from(schema.lookChanges).where(eq(schema.lookChanges.pushed, false));
  const [found] = db.all<{ any: number; looks: number }>(
    sql`SELECT ${or(...rows.map((each) => exists(each)))} AS "any", ${exists(looks)} AS "looks"`,
  );
  if (found === undefined || found.any !== 0) return true;
  return found.looks !== 0 && look !== null && unpushedLooks(db, 1, look, () => {}).length > 0;
};

/** Rows one step of a push's read reads (#1450). */
const UNPUSHED_AT_ONCE = 250;

/**
 * Up to [limit] rows of a table, read `UNPUSHED_AT_ONCE` a step: [read] gives up to [count]
 * rows after the one [after] names (null: from the first), each with the key the next read
 * goes on after.
 */
function* inChunks<K, R>(
  limit: number,
  read: (after: K | null, count: number) => readonly { readonly after: K; readonly row: R }[],
): Generator<void, R[]> {
  const rows: R[] = [];
  for (let after: K | null = null; rows.length < limit;) {
    const count = Math.min(UNPUSHED_AT_ONCE, limit - rows.length);
    const chunk = read(after, count);
    for (const each of chunk) rows.push(each.row);
    const last = chunk[chunk.length - 1];
    if (last === undefined || chunk.length < count) break;
    after = last.after;
    yield;
  }
  return rows;
}

/**
 * `selectUnpushed` as steps for work that runs in slices (#1450): one table's read each, so
 * a push's read of up to [limit] rows a table never holds the JavaScript thread whole.
 */
export function* selectUnpushedSteps(
  db: LibraryDatabase,
  limit: number,
  preferenceValue: (key: string) => string | null,
  look: LookFieldsReader | null = null,
  takesPlayRemovals = true,
): Generator<void, UnpushedRows> {
  const { accountSongs, playlists, tracks } = schema;
  const { preferenceChanges } = schema;
  const { playEvents, syncRemovals } = schema;
  const { marks, mark } = marker();

  /** The removals of [kind] whose rows are gone, as tombstones. */
  const removals = (kind: RemovalKind) =>
    db
      .select()
      .from(syncRemovals)
      .where(eq(syncRemovals.kind, kind))
      .orderBy(asc(syncRemovals.id))
      .limit(limit)
      .all()
      .map((row) => {
        mark(kind, row.id, { table: "removals", kind, id: row.id, changedAt: row.changedAt });
        return {
          id: row.id,
          changedAt: row.changedAt,
          phoneId: row.phoneId,
          deleted: true as const,
        };
      });

  const songs = yield* inChunks(limit, (after: string | null, count) =>
    db
      .select()
      .from(accountSongs)
      .where(
        and(
          eq(accountSongs.pushed, false),
          after === null ? undefined : gt(accountSongs.recordingKey, after),
        ),
      )
      .orderBy(asc(accountSongs.recordingKey))
      .limit(count)
      .all()
      .map((row) => {
        mark("songs", row.recordingKey, {
          table: "songs",
          key: row.recordingKey,
          changedAt: row.changedAt,
        });
        return { after: row.recordingKey, row: songRow(row) };
      }),
  );

  yield;
  const playlistRows = db
    .select()
    .from(playlists)
    .where(waiting.playlists())
    .orderBy(asc(playlists.id))
    .limit(limit)
    .all()
    .map((row) => playlistRow(row, mark));

  yield;
  // Entries are read in their local ids' order: each chunk goes on after the last one's, as marked.
  const entries = yield* inChunks(limit, (after: number | null, count) => {
    const ids: number[] = [];
    const marking: Mark = (table, id, from) => {
      mark(table, id, from);
      if (from.table === "entries") ids.push(from.id);
    };
    return unpushedEntries(db, ownPlaylist(), count, marking, after ?? 0).map((row, n) => ({
      after: ids[n] ?? 0,
      row,
    }));
  });

  yield;
  const stars = (yield* inChunks(limit, (after: number | null, count) =>
    unpushedStars(db, count, after ?? 0, mark),
  )).flat();

  yield;
  const preferences = db
    .select()
    .from(preferenceChanges)
    .where(waiting.preferences())
    .orderBy(asc(preferenceChanges.key))
    .limit(limit)
    .all()
    .map((row): SyncPreference => {
      mark("preferences", row.key, {
        table: "preferences",
        key: row.key,
        changedAt: row.changedAt,
      });
      return {
        id: row.key,
        changedAt: row.changedAt,
        phoneId: row.phoneId,
        deleted: false,
        value: preferenceValue(row.key),
      };
    });

  /** Up to [count] plays waiting to go up, after the play [after]. */
  const unpushedPlays = (after: number | null, count: number) =>
    db
      .select({
        ...getTableColumns(playEvents),
        contextPlaylistId: sql<string | null>`CASE WHEN ${playEvents.contextType} = 'playlist' THEN
        (SELECT sync_id FROM playlists WHERE id = CAST(${playEvents.contextId} AS INTEGER))
        ELSE NULL END`,
        currentTitle: tracks.title,
        currentArtist: tracks.artistCredit,
        currentAlbum: schema.albums.title,
      })
      .from(playEvents)
      .leftJoin(tracks, eq(playEvents.trackId, tracks.id))
      .leftJoin(schema.albums, eq(tracks.albumId, schema.albums.id))
      .where(and(waiting.plays(), after === null ? undefined : gt(playEvents.id, after)))
      .orderBy(asc(playEvents.id))
      .limit(count)
      .all();
  /** A play waiting to go up, as the service's row (null: not one to name yet). */
  const playRow = (row: ReturnType<typeof unpushedPlays>[number]): SyncPlayRow | null => {
    if (row.syncId === null || row.recordingKey === null) return null;
    mark("plays", row.syncId, { table: "plays", id: row.id });
    return {
      id: row.syncId,
      songId: row.recordingKey,
      startedAt: row.startedAt,
      listenedMs: row.listenedMs,
      durationMs: row.durationMs,
      endReason: row.endReason,
      counted: row.counted,
      contextType: row.contextType,
      contextId: row.contextId,
      contextPlaylistId: row.contextPlaylistId,
      source: row.source,
      importedFrom: row.importedFrom === "streamed-counter" ? null : row.importedFrom,
      snapshot: wireSnapshot(
        row.snapshot ?? {
          title: row.currentTitle ?? UNKNOWN_SONG_TITLE,
          artist: row.currentArtist ?? "",
          album: row.currentAlbum,
          artworkPath: null,
          thumbPath: null,
        },
      ),
      videoId: row.videoId,
    };
  };

  yield;
  const plays = yield* inChunks(limit, (after: number | null, count) =>
    unpushedPlays(after, count).flatMap((row) => {
      const play = playRow(row);
      return play === null ? [] : [{ after: row.id, row: play }];
    }),
  );

  const { follows, hiddenFollowReleases, notifiedFollowShows, dismissedFollowSuggestions } = schema;
  yield;
  const followRows = db
    .select()
    .from(follows)
    .where(eq(follows.pushed, false))
    .orderBy(asc(follows.key))
    .limit(limit)
    .all()
    .map((row): SyncFollow => {
      mark("follows", row.key, { table: "follows", key: row.key, changedAt: row.changedAt });
      return row.deleted
        ? { id: row.key, ...stamp(row), deleted: true }
        : {
            id: row.key,
            ...stamp(row),
            deleted: false,
            name: row.name,
            level: row.level,
            followedAt: row.followedAt,
            deezerId: row.deezerId,
            ytBrowseId: row.ytBrowseId,
          };
    });

  /** Rows of a table whose id is all they carry (a removed play, a hidden release, a notified show). */
  const idRows = (
    table: "playRemovals" | "hiddenReleases" | "notifiedShows",
    rows: readonly {
      readonly id: string;
      readonly changedAt: number;
      readonly phoneId: string;
      readonly deleted: boolean;
    }[],
  ) =>
    rows.map((row) => {
      mark(table, row.id, { table, key: row.id, changedAt: row.changedAt });
      return { id: row.id, ...stamp(row) } as SyncTables[typeof table][number];
    });
  const { playRemovals } = schema;
  yield;
  const removedPlays = takesPlayRemovals
    ? idRows(
        "playRemovals",
        db
          .select({ ...getTableColumns(playRemovals), id: playRemovals.playId })
          .from(playRemovals)
          .where(eq(playRemovals.pushed, false))
          .orderBy(asc(playRemovals.playId))
          .limit(limit)
          .all(),
      )
    : [];
  yield;
  const hiddenReleases = idRows(
    "hiddenReleases",
    db
      .select({ ...getTableColumns(hiddenFollowReleases), id: hiddenFollowReleases.key })
      .from(hiddenFollowReleases)
      .where(eq(hiddenFollowReleases.pushed, false))
      .orderBy(asc(hiddenFollowReleases.key))
      .limit(limit)
      .all(),
  );
  yield;
  const notifiedShows = idRows(
    "notifiedShows",
    db
      .select()
      .from(notifiedFollowShows)
      .where(eq(notifiedFollowShows.pushed, false))
      .orderBy(asc(notifiedFollowShows.id))
      .limit(limit)
      .all(),
  );
  yield;
  const dismissedSuggestions = db
    .select()
    .from(dismissedFollowSuggestions)
    .where(eq(dismissedFollowSuggestions.pushed, false))
    .orderBy(asc(dismissedFollowSuggestions.key))
    .limit(limit)
    .all()
    .map((row): SyncDismissedSuggestion => {
      mark("dismissedSuggestions", row.key, {
        table: "dismissedSuggestions",
        key: row.key,
        changedAt: row.changedAt,
      });
      return row.deleted
        ? { id: row.key, ...stamp(row), deleted: true }
        : { id: row.key, ...stamp(row), deleted: false, dismissedAt: row.dismissedAt };
    });

  const { dislikes } = schema;
  yield;
  const dislikeRows = db
    .select({
      key: dislikes.songKey,
      recordingKey: tracks.recordingKey,
      title: dislikes.title,
      artists: dislikes.artists,
      durationMs: dislikes.durationMs,
      dislikedAt: dislikes.dislikedAt,
      changedAt: dislikes.changedAt,
      phoneId: dislikes.phoneId,
      deleted: dislikes.deleted,
    })
    .from(dislikes)
    .leftJoin(tracks, libraryDislike)
    .where(waiting.dislikes())
    .orderBy(asc(dislikes.songKey))
    .limit(limit)
    .all()
    .map((row): SyncDislike => {
      const id = row.recordingKey ?? row.key;
      mark("dislikes", id, { table: "dislikes", key: row.key, changedAt: row.changedAt });
      return row.deleted
        ? { id, ...stamp(row), deleted: true }
        : {
            id,
            ...stamp(row),
            deleted: false,
            title: row.title,
            artists: row.artists,
            durationMs: row.durationMs,
            dislikedAt: row.dislikedAt,
          };
    });

  yield;
  yield;
  const looks = look === null ? [] : unpushedLooks(db, limit, look, mark);

  const entryRemovals = removals("playlistEntries");
  yield;
  dropLiveStarRemovals(db);
  const starRemovals = removals("favorites");
  return {
    rows: {
      songs,
      playlists: playlistRows,
      playlistEntries: [...entries, ...entryRemovals],
      // Two Tracks with one key are one song for the account: one star, the later change.
      favorites: mergeRows([], [...stars, ...starRemovals]).rows,
      preferences,
      playRemovals: removedPlays,
      plays,
      follows: followRows,
      hiddenReleases,
      notifiedShows,
      dismissedSuggestions,
      // As stars: two Tracks with one key are one song for the account.
      dislikes: mergeRows([], dislikeRows).rows,
      looks,
    },
    marks,
  };
}

/**
 * Up to [limit] saved Looks changed here, with their fields as [look] gives them. A Look whose
 * stamp says it's kept but that the app no longer holds waits: only a deletion stamped here
 * removes a Look from the account.
 */
const unpushedLooks = (
  db: LibraryDatabase,
  limit: number,
  look: LookFieldsReader,
  mark: Mark,
): SyncLook[] => {
  const { lookChanges } = schema;
  return db
    .select()
    .from(lookChanges)
    .where(eq(lookChanges.pushed, false))
    .orderBy(asc(lookChanges.id))
    .all()
    .flatMap((row): { look: SyncLook; publishedOnAccount: boolean }[] => {
      const base = { id: row.id, changedAt: row.changedAt, phoneId: row.phoneId };
      const publishedOnAccount = row.published;
      if (row.deleted) return [{ look: { ...base, deleted: true }, publishedOnAccount }];
      const fields = look(row.id);
      return fields === null
        ? []
        : [{ look: { ...base, deleted: false, ...fields }, publishedOnAccount }];
    })
    .slice(0, limit)
    .map(({ look: row, publishedOnAccount }) => {
      mark("looks", row.id, {
        table: "looks",
        key: row.id,
        changedAt: row.changedAt,
        published: !row.deleted && row.published,
        publishedOnAccount,
      });
      return row;
    });
};

/** The dislikes of YT Music songs, by how their key starts (Core's `ytTrackId`). */
const YT_DISLIKES = "yt:%";

/** A Library song's dislike and its Track: the dislike is kept under the Track's id as text. */
const libraryDislike = sql`${schema.tracks.id} = CAST(${schema.dislikes.songKey} AS INTEGER)
  AND ${schema.dislikes.songKey} NOT LIKE ${YT_DISLIKES}`;

/** The tables a push mark names by one text key: the follow tables, removed plays, dislikes and Looks. */
const followRows = {
  follows: { table: schema.follows, key: schema.follows.key },
  hiddenReleases: { table: schema.hiddenFollowReleases, key: schema.hiddenFollowReleases.key },
  notifiedShows: { table: schema.notifiedFollowShows, key: schema.notifiedFollowShows.id },
  dismissedSuggestions: {
    table: schema.dismissedFollowSuggestions,
    key: schema.dismissedFollowSuggestions.key,
  },
  playRemovals: { table: schema.playRemovals, key: schema.playRemovals.playId },
  dislikes: { table: schema.dislikes, key: schema.dislikes.songKey },
  looks: { table: schema.lookChanges, key: schema.lookChanges.id },
} as const;

/** A song's star waiting to go up, with what files it under (Core's `starWireId`). */
interface UnpushedStar {
  readonly songId: number;
  readonly syncId: string | null;
  readonly addedAt: number;
  readonly changedAt: number;
  readonly phoneId: string;
  readonly deleted: number;
  readonly fileKey: string | null;
  readonly videoId: string | null;
  readonly recordingKey: string | null;
  /** Whether the account removed the song with [fileKey]. */
  readonly songGone: number;
}

/**
 * Up to [count] songs' stars waiting to go up, after the song [after], each one favorite on
 * the account (Core's `starWireId`): a song with a Library file under a file's recording key
 * (a Library favorite; the one it's held under when a file has it or the account still has that
 * song, else its first file's); one without, under the id the account holds it under, carrying the
 * song it streams (`selectFavoriteWithoutFile`). A `yt:` id it no longer goes up under goes
 * up removed (Core's `starLeftId`), as does any other once it's unstarred. A star with no id stays on this phone, marked pushed.
 */
const unpushedStars = (
  db: LibraryDatabase,
  count: number,
  after: number,
  mark: Mark,
): { after: number; row: SyncFavorite[] }[] => {
  const stars = db.all<UnpushedStar>(
    sql`SELECT *, EXISTS (SELECT 1 FROM account_songs WHERE recording_key = "fileKey" AND deleted)
        AS "songGone"
      FROM (SELECT s.song_id AS "songId", s.sync_id AS "syncId", s.added_at AS "addedAt",
        s.changed_at AS "changedAt", s.phone_id AS "phoneId", s.deleted AS "deleted",
        ${starFileKey} AS "fileKey",
        ${starAlias("v:")} AS "videoId", ${starAlias("k:")} AS "recordingKey"
      FROM song_stars AS s WHERE NOT s.pushed AND s.song_id > ${after}
      ORDER BY s.song_id LIMIT ${count}) ORDER BY "songId"`,
  );
  return stars.map((star) => ({ after: star.songId, row: starRows(db, star, mark) }));
};

/** The favorites [star] goes up as (`unpushedStars`): none for one with no id. */
const starRows = (db: LibraryDatabase, star: UnpushedStar, mark: Mark): SyncFavorite[] => {
  {
    const id = starWireId(star);
    if (id === null) {
      db.update(schema.songStars)
        .set({ pushed: true })
        .where(
          and(
            eq(schema.songStars.songId, star.songId),
            eq(schema.songStars.changedAt, star.changedAt),
          ),
        )
        .run();
      return [];
    }
    mark("favorites", id, {
      table: "stars",
      songId: star.songId,
      changedAt: star.changedAt,
      syncId: id,
    });
    const changed = { changedAt: star.changedAt, phoneId: star.phoneId };
    const left = starLeftId(star.syncId, id);
    const removal = (from: string): SyncFavorite => ({ id: from, ...changed, deleted: true });
    // Unstarred, it leaves every id the account holds it under: another phone may hold it under
    // the key a file here had before a retag.
    if (star.deleted !== 0) return [...new Set([star.syncId ?? id, id])].map(removal);
    const gone = left === null ? [] : [removal(left)];
    // A Library favorite clears the song the account may hold for it, but one leaving a `yt:` id
    // (its song downloaded) carries the song: a phone without the file finds it by its video. So
    // does one whose song the account removed (Remove from Library on another phone, which this
    // phone's file outlives), as its playlist entries do (`leftSong`): no song will come for it.
    const song =
      star.fileKey === null
        ? (selectFavoriteWithoutFile(db, songFavoriteId(star.songId))?.song ?? null)
        : left === null && star.songGone === 0
          ? null
          : selectStarredSong(db, star.songId);
    const row: SyncFavorite = {
      id,
      ...changed,
      deleted: false,
      addedAt: star.addedAt,
      ytSong: song === null ? null : writePlaylistEntrySong(song),
    };
    return [...gone, row];
  }
};

/**
 * Records that the account has the changes behind [marks] (`selectUnpushed`).
 * A row changed again since it was read keeps waiting. A row the service
 * stored with its own time, because the one pushed was ahead of its clock
 * ([storedAt], by mark), takes that time, so the phone and the service agree.
 */
export const markPushed = (
  db: LibraryDatabase,
  marks: readonly PushMark[],
  storedAt: ReadonlyMap<PushMark, number> = new Map(),
): void => {
  db.transaction((tx) => finishSteps(markPushedSteps(tx, marks, storedAt)));
};

/** How many push marks one step of `markPushedSteps` records. */
const MARKS_AT_ONCE = 50;

/**
 * `markPushed` as steps for work that runs in slices (#1450): up to `MARKS_AT_ONCE` marks a
 * step, each step its own transaction. A sync stopped between steps leaves the rest waiting,
 * and they go up again with the next push, which the account takes as no change.
 */
export function* markPushedSteps(
  db: LibraryDatabase,
  marks: readonly PushMark[],
  storedAt: ReadonlyMap<PushMark, number> = new Map(),
): Generator<void, void> {
  for (let start = 0; start < marks.length; start += MARKS_AT_ONCE) {
    if (start > 0) yield;
    markSome(db, marks.slice(start, start + MARKS_AT_ONCE), storedAt);
  }
}

const markSome = (
  db: LibraryDatabase,
  marks: readonly PushMark[],
  storedAt: ReadonlyMap<PushMark, number>,
): void => {
  /** What a pushed row behind [from] becomes. */
  const pushedAs = (from: PushMark & { readonly changedAt: number }) => {
    const at = storedAt.get(from);
    return at === undefined || at >= from.changedAt
      ? { pushed: true }
      : { pushed: true, changedAt: at };
  };
  const { accountSongs, playlists, playlistItems, songStars, preferenceChanges, playEvents } =
    schema;
  const { syncRemovals } = schema;
  db.transaction((tx) => {
    const plays: number[] = [];
    for (const from of marks) {
      switch (from.table) {
        case "songs":
          tx.update(accountSongs)
            .set(pushedAs(from))
            .where(
              and(
                eq(accountSongs.recordingKey, from.key),
                eq(accountSongs.changedAt, from.changedAt),
              ),
            )
            .run();
          break;
        case "playlists":
          tx.update(playlists)
            .set(pushedAs(from))
            .where(and(eq(playlists.id, from.id), eq(playlists.changedAt, from.changedAt)))
            .run();
          break;
        case "entries":
          tx.update(playlistItems)
            .set(pushedAs(from))
            .where(and(eq(playlistItems.id, from.id), eq(playlistItems.changedAt, from.changedAt)))
            .run();
          break;
        case "stars":
          tx.update(songStars)
            .set({ ...pushedAs(from), syncId: from.syncId })
            .where(and(eq(songStars.songId, from.songId), eq(songStars.changedAt, from.changedAt)))
            .run();
          break;
        case "preferences":
          tx.update(preferenceChanges)
            .set(pushedAs(from))
            .where(
              and(
                eq(preferenceChanges.key, from.key),
                eq(preferenceChanges.changedAt, from.changedAt),
              ),
            )
            .run();
          break;
        case "follows":
        case "hiddenReleases":
        case "notifiedShows":
        case "dismissedSuggestions":
        case "playRemovals":
        case "dislikes":
        case "looks": {
          const { table, key } = followRows[from.table];
          tx.update(table)
            .set(pushedAs(from))
            .where(and(eq(key, from.key), eq(table.changedAt, from.changedAt)))
            .run();
          // The account has the Look as pushed, even when it changed here again since.
          if (from.table === "looks") {
            tx.update(schema.lookChanges)
              .set({ published: from.published })
              .where(eq(schema.lookChanges.id, from.key))
              .run();
          }
          break;
        }
        case "plays":
          plays.push(from.id);
          break;
        case "removals":
          tx.delete(syncRemovals)
            .where(
              and(
                eq(syncRemovals.kind, from.kind),
                eq(syncRemovals.id, from.id),
                eq(syncRemovals.changedAt, from.changedAt),
              ),
            )
            .run();
          break;
      }
    }
    for (const ids of chunks(plays)) {
      tx.update(playEvents).set({ pushed: true }).where(inArray(playEvents.id, ids)).run();
    }
  });
};

// --- The song list -------------------------------------------------------------

/** Rows one step of a sync's song-list reads takes (#1450). */
const SONGS_AT_ONCE = 250;
/** Songs one step of a sync's song-list writes writes, in one transaction (#1450). */
const SONG_WRITES_AT_ONCE = 50;

/**
 * The phone's songs as the account would hold them: every Track with a file and a key, by id,
 * `SONGS_AT_ONCE` a step.
 */
function* selectPhoneSongsSteps(db: LibraryDatabase): Generator<void, PhoneSong[]> {
  const { tracks, albums, genres } = schema;
  const songs: PhoneSong[] = [];
  for (let after = 0; ;) {
    const rows = db
      .select({
        id: tracks.id,
        recordingKey: sql<string>`${tracks.recordingKey}`,
        title: tracks.title,
        credit: tracks.artistCredit,
        album: albums.title,
        albumArtist: albums.albumArtistCredit,
        discNumber: tracks.discNumber,
        trackNumber: tracks.trackNumber,
        durationMs: tracks.durationMs,
        releaseDate: tracks.releaseDate,
        year: tracks.year,
        genre: genres.name,
        videoId: tracks.videoId,
        addedAt: tracks.addedAt,
      })
      .from(tracks)
      .innerJoin(albums, eq(tracks.albumId, albums.id))
      .leftJoin(genres, eq(tracks.genreId, genres.id))
      .where(and(gt(tracks.id, after), hasFile, isNotNull(tracks.recordingKey)))
      .orderBy(asc(tracks.id))
      .limit(SONGS_AT_ONCE)
      .all();
    for (const { id, recordingKey, ...fields } of rows) {
      songs.push({
        recordingKey,
        fields: { ...fields, album: fields.album === UNKNOWN_ALBUM ? null : fields.album },
      });
      after = id;
    }
    if (rows.length < SONGS_AT_ONCE) return songs;
    yield;
  }
}

/** The account's song list as this phone keeps it, `SONGS_AT_ONCE` a step. */
function* selectAccountSongsSteps(db: LibraryDatabase): Generator<void, AccountSongState[]> {
  const { accountSongs } = schema;
  const account: AccountSongState[] = [];
  for (let after: string | null = null; ;) {
    const rows = db
      .select()
      .from(accountSongs)
      .where(after === null ? undefined : gt(accountSongs.recordingKey, after))
      .orderBy(asc(accountSongs.recordingKey))
      .limit(SONGS_AT_ONCE)
      .all();
    for (const row of rows) {
      account.push({ row: songRow(row), local: row.local });
      after = row.recordingKey;
    }
    if (rows.length < SONGS_AT_ONCE) return account;
    yield;
  }
}

/**
 * Brings the account's song list up to date with the phone's (Core's
 * `planSongSync`): the songs it lacks, and those retagged here, wait to go
 * up as of [now].
 */
export const planSongs = (db: LibraryDatabase, now: number): void => {
  db.transaction((tx) => finishSteps(planSongsSteps(tx, now)));
};

/**
 * `planSongs` as steps for work that runs in slices (#1450): the song lists read a few
 * hundred rows a step, then planned, then written `SONG_WRITES_AT_ONCE` songs a step, each
 * step's writes one transaction. A change to the Library meanwhile (a scan) marks the songs
 * changed again, and the next sync plans them anew.
 */
export function* planSongsSteps(db: LibraryDatabase, now: number): Generator<void, void> {
  const { accountSongs } = schema;
  const account = yield* selectAccountSongsSteps(db);
  yield;
  const phone = yield* selectPhoneSongsSteps(db);
  yield;
  const plan = planSongSync({ phone, account, now, phoneId: selectPhoneId(db) });
  if (plan.push.length === 0 && plan.local.length === 0) return;
  const local = new Map(plan.local.map((entry) => [entry.recordingKey, entry.local]));
  const pushed = plan.push.map((row) => {
    const values = {
      song: storedSong(row),
      ...stamp(row),
      pushed: false,
      local: local.get(row.id) ?? null,
    };
    local.delete(row.id);
    return { recordingKey: row.id, values };
  });
  const localOnly = [...local];
  for (let start = 0; start < pushed.length; start += SONG_WRITES_AT_ONCE) {
    yield;
    db.transaction((tx) => {
      for (const { recordingKey, values } of pushed.slice(start, start + SONG_WRITES_AT_ONCE)) {
        tx.insert(accountSongs)
          .values({ recordingKey, ...values })
          .onConflictDoUpdate({ target: accountSongs.recordingKey, set: values })
          .run();
      }
    });
  }
  for (let start = 0; start < localOnly.length; start += SONG_WRITES_AT_ONCE) {
    yield;
    db.transaction((tx) => {
      for (const [recordingKey, text] of localOnly.slice(start, start + SONG_WRITES_AT_ONCE)) {
        tx.update(accountSongs)
          .set({ local: text })
          .where(eq(accountSongs.recordingKey, recordingKey))
          .run();
      }
    });
  }
}

/**
 * Tracks [leaving] their recording keys while the Library is joined with an
 * account (Core's `songsLeaving`): a song no Track keeps leaves the account,
 * as a tombstone the next push sends; a retagged Track's star leaves its old
 * key, and a removed one's stays (`keepStars` keeps it). [removed] Tracks
 * leave the Library, with the playlist entries still holding them (kept
 * ones, `keepPlaylistEntries`, hold none by then), except those of another
 * account's collaborative playlist, which stay; retagged ones keep
 * theirs. Run it in the transaction that removes the Tracks, after it keeps
 * their entries and before it deletes them, or that retags them, after.
 */
export const leaveKeys = (
  tx: LibraryDatabase,
  leaving: readonly { readonly trackId: number; readonly recordingKey: string }[],
  { removed, now }: { readonly removed: boolean; readonly now: number },
): void => {
  if (leaving.length === 0 || selectJoinedAccount(tx) === null) return;
  const { favorites, playlistItems, accountSongs, syncRemovals } = schema;
  const ids = leaving.map((track) => track.trackId);
  const keys = [...new Set(leaving.map((track) => track.recordingKey))];
  // A star or an entry the account may hold: live, or removed here since the last push.
  const onAccount = (table: typeof favorites | typeof playlistItems) =>
    or(eq(table.deleted, false), eq(table.pushed, false));
  const stars = new Map(
    chunks(ids).flatMap((some) =>
      tx
        .select({
          trackId: favorites.trackId,
          changedAt: favorites.changedAt,
          deleted: favorites.deleted,
        })
        .from(favorites)
        .where(and(inArray(favorites.trackId, some), onAccount(favorites)))
        .all()
        .map((row) => [row.trackId, { changedAt: row.changedAt, deleted: row.deleted }] as const),
    ),
  );
  const entries = new Map<number, { id: string; changedAt: number }[]>();
  for (const some of removed ? chunks(ids) : []) {
    const rows = tx
      .select({
        trackId: sql<number>`${playlistItems.trackId}`,
        id: playlistItems.syncId,
        changedAt: playlistItems.changedAt,
      })
      .from(playlistItems)
      .innerJoin(schema.playlists, eq(playlistItems.playlistId, schema.playlists.id))
      .where(
        and(
          inArray(playlistItems.trackId, some),
          onAccount(playlistItems),
          // Another account's collaborative playlist keeps its entries (`deleteTracksById`).
          notMemberPlaylist(schema.playlists.syncId),
        ),
      )
      .all();
    for (const { trackId, ...entry } of rows) {
      const held = entries.get(trackId);
      if (held === undefined) entries.set(trackId, [entry]);
      else held.push(entry);
    }
  }
  const staying = stayingTracks(tx, keys, new Set(ids));
  const account = chunks(keys).flatMap((some) =>
    tx
      .select({
        recordingKey: accountSongs.recordingKey,
        changedAt: accountSongs.changedAt,
        deleted: accountSongs.deleted,
      })
      .from(accountSongs)
      .where(inArray(accountSongs.recordingKey, some))
      .all(),
  );
  const removal = songsLeaving({
    removed,
    leaving: leaving.map((track) => ({
      recordingKey: track.recordingKey,
      star: stars.get(track.trackId) ?? null,
      entries: entries.get(track.trackId) ?? [],
    })),
    staying,
    account,
    now,
    phoneId: selectPhoneId(tx),
  });
  for (const row of removal.songs) {
    const values = { song: null, ...stamp(row), pushed: false, local: null };
    tx.insert(accountSongs)
      .values({ recordingKey: row.id, ...values })
      .onConflictDoUpdate({ target: accountSongs.recordingKey, set: values })
      .run();
  }
  const outgoing = [
    ...removal.favorites.map((row) => ({ kind: "favorites" as const, row })),
    ...removal.playlistEntries.map((row) => ({ kind: "playlistEntries" as const, row })),
  ];
  for (const { kind, row } of outgoing) {
    const values = { changedAt: row.changedAt, phoneId: row.phoneId };
    tx.insert(syncRemovals)
      .values({ kind, id: row.id, ...values })
      .onConflictDoUpdate({ target: [syncRemovals.kind, syncRemovals.id], set: values })
      .run();
  }
  if (removed) return;
  // Retagged: the star and the entries stay with the Track, and go up again under its new key.
  for (const some of chunks(ids)) {
    // The star's old key goes as a removal stamped alike (`songsLeaving`): a retag is no change to it.
    tx.update(schema.songStars)
      .set(stampedOnItsOwn(schema.songStars))
      .where(
        and(
          inArray(
            schema.songStars.songId,
            tx
              .select({ songId: schema.songFiles.songId })
              .from(schema.songFiles)
              .where(inArray(schema.songFiles.trackId, some)),
          ),
          eq(schema.songStars.deleted, false),
        ),
      )
      .run();
    tx.update(playlistItems)
      .set(stamped(playlistItems, now))
      .where(and(inArray(playlistItems.trackId, some), eq(playlistItems.deleted, false)))
      .run();
    // So does the dislike, kept under the Track's id.
    tx.update(schema.dislikes)
      .set(stamped(schema.dislikes, now))
      .where(
        and(inArray(schema.dislikes.songKey, some.map(String)), eq(schema.dislikes.deleted, false)),
      )
      .run();
  }
};

// --- What comes down -----------------------------------------------------------

/** What applying rows from the account changed on the phone. */
export interface PulledChanges {
  readonly songs: boolean;
  readonly playlists: boolean;
  readonly favorites: boolean;
  readonly plays: boolean;
  /** Plays here were removed from Listening History, or brought back. */
  readonly playRemovals: boolean;
  /** Follows, hidden releases or notified shows changed. */
  readonly follows: boolean;
  /** Dismissed follow suggestions changed (a dismissal or its Undo). */
  readonly dismissedSuggestions: boolean;
  /** Dislikes changed (one set or removed). */
  readonly dislikes: boolean;
  /** The synced preferences whose value changed, with the value (null: none, its default). */
  readonly preferences: readonly { readonly key: string; readonly value: string | null }[];
  /** The saved Looks the account changed, each as it now is (a deletion's tombstone). */
  readonly looks: readonly SyncLook[];
}

/** `PulledChanges` while they are gathered. */
type Changed = {
  -readonly [K in Exclude<keyof PulledChanges, "preferences" | "looks">]: PulledChanges[K];
} & {
  preferences: { key: string; value: string | null }[];
  looks: SyncLook[];
};

const nothingChanged = (): Changed => ({
  songs: false,
  playlists: false,
  favorites: false,
  plays: false,
  playRemovals: false,
  follows: false,
  dismissedSuggestions: false,
  dislikes: false,
  preferences: [],
  looks: [],
});

/** A Track as Core's `collaborativeEntryMatcher` reads it, with its id here. */
export type MatchTrack = EntryTrack & { readonly id: number };

/** How pulled rows find their place on this device. */
interface Placing {
  /** Which Track each recording key is (`selectAccountTrackIds`). */
  readonly trackIds: ReadonlyMap<string, number>;
  /** The collaborative playlists the device holds a record of, by sync id. */
  readonly collaborative: ReadonlySet<string>;
  /** The same playlists, by their id here. */
  readonly collaborativeIds: ReadonlySet<number>;
  /** What this device plays for a collaborative playlist's Library entry. */
  readonly match: (entry: CollaborativeLibraryEntry) => CollaborativeEntryMatch<MatchTrack> | null;
  readonly phoneId: string;
  /** The collaborative playlists (ids here) a change this device didn't make reached. */
  readonly changedElsewhere: Set<number>;
}

/** The Library entries among [entries]: those naming a song by its recording key. */
const libraryEntries = (entries: readonly SyncPlaylistEntry[]) =>
  entries.flatMap((row) =>
    "playlistId" in row && row.songId !== null
      ? [{ songId: row.songId, title: row.title ?? null, videoId: row.videoId ?? null }]
      : [],
  );

/**
 * The Tracks Core's `collaborativeEntryMatcher` could pick for [entries]: those with one of
 * their recording keys or video ids, or a title that matches as theirs does (`matchTitle`, and
 * any Track not given one yet). The matcher finds among them what it would among every Track.
 */
export const entryCandidates = (
  tx: LibraryDatabase,
  entries: readonly SyncPlaylistEntry[],
): MatchTrack[] => {
  const { tracks, albums } = schema;
  const wanted = libraryEntries(entries);
  const read = (where: SQL) =>
    tx
      .select({
        id: tracks.id,
        recordingKey: sql<string>`${tracks.recordingKey}`,
        title: tracks.title,
        artist: tracks.artistCredit,
        album: albums.title,
        durationMs: tracks.durationMs,
        videoId: tracks.videoId,
      })
      .from(tracks)
      .innerJoin(albums, eq(tracks.albumId, albums.id))
      .where(and(isNotNull(tracks.recordingKey), where))
      .all();
  const found = new Map<number, MatchTrack>();
  const by = (
    column: typeof tracks.recordingKey | typeof tracks.videoId | typeof tracks.matchTitle,
    values: readonly (string | null)[],
  ) => {
    const some = [...new Set(values.filter((value): value is string => value !== null))];
    for (const chunk of chunks(some)) {
      for (const row of read(inArray(column, chunk))) found.set(row.id, row);
    }
  };
  by(
    tracks.recordingKey,
    wanted.map((entry) => entry.songId),
  );
  by(
    tracks.videoId,
    wanted.map((entry) => entry.videoId),
  );
  by(
    tracks.matchTitle,
    wanted.map((entry) => (entry.title === null ? null : recordingMatchTitle(entry.title))),
  );
  if (wanted.some((entry) => entry.title !== null)) {
    for (const row of read(isNull(tracks.matchTitle))) found.set(row.id, row);
  }
  return [...found.values()].sort((a, b) => a.id - b.id);
};

/**
 * How [tx] places pulled rows: [trackIds] for recording keys, and for a collaborative
 * playlist's Library entries a matcher over the Tracks the pulled [entries] could be.
 */
const placing = (
  tx: LibraryDatabase,
  trackIds: ReadonlyMap<string, number>,
  entries: readonly SyncPlaylistEntry[],
): Placing => {
  const { collaborations, playlists } = schema;
  const held = tx
    .select({ syncId: collaborations.playlistSyncId, id: playlists.id })
    .from(collaborations)
    .leftJoin(playlists, eq(playlists.syncId, collaborations.playlistSyncId))
    .all();
  let matcher: Placing["match"] | null = null;
  return {
    trackIds,
    collaborative: new Set(held.map((row) => row.syncId)),
    collaborativeIds: new Set(held.flatMap((row) => (row.id === null ? [] : [row.id]))),
    match: (entry) => {
      matcher ??= collaborativeEntryMatcher(entryCandidates(tx, entries));
      return matcher(entry);
    },
    phoneId: selectPhoneId(tx),
    changedElsewhere: new Set(),
  };
};

/** Marks the collaborative playlists a pull changed from elsewhere as not seen here yet. */
const markUnseen = (tx: LibraryDatabase, place: Placing): void => {
  const { collaborations, playlists } = schema;
  for (const ids of chunks([...place.changedElsewhere])) {
    tx.update(collaborations)
      .set({ unseen: true })
      .where(
        inArray(
          collaborations.playlistSyncId,
          tx.select({ syncId: playlists.syncId }).from(playlists).where(inArray(playlists.id, ids)),
        ),
      )
      .run();
  }
};

/** Whether change [row] wins over the [held] change of the same row (Core's `mergeRows`). */
const wins = (row: SyncRow, held: Omit<SyncRow, "id"> | undefined): boolean =>
  held === undefined || mergeRows([{ ...held, id: row.id }], [row]).accepted.length > 0;

/** Whether an entry's change [row] wins over the [held] one (Core's `mergePlaylistEntries`). */
const entryWins = (row: SyncEntryRow, held: Omit<SyncEntryRow, "id"> | undefined): boolean =>
  held === undefined || mergePlaylistEntries([{ ...held, id: row.id }], [row]).accepted.length > 0;

type PendingKind = "playlistEntries" | "favorites" | "plays" | "dislikes";

const pendingRow = (tx: LibraryDatabase, kind: PendingKind, id: string) => {
  const { syncPending } = schema;
  const held = tx
    .select({ row: syncPending.row })
    .from(syncPending)
    .where(and(eq(syncPending.kind, kind), eq(syncPending.id, id)))
    .get();
  return held === undefined ? undefined : (JSON.parse(held.row) as SyncRow);
};

const unpend = (tx: LibraryDatabase, kind: PendingKind, id: string): void => {
  const { syncPending } = schema;
  tx.delete(syncPending)
    .where(and(eq(syncPending.kind, kind), eq(syncPending.id, id)))
    .run();
};

/** Keeps [row] until the song ([songKey]) or playlist ([playlistKey]) it needs is on the phone. */
const pend = (
  tx: LibraryDatabase,
  kind: PendingKind,
  row: { readonly id: string },
  waitsFor: { readonly songKey?: string | null; readonly playlistKey?: string | null },
): void => {
  const { syncPending } = schema;
  const values = {
    songKey: waitsFor.songKey ?? null,
    playlistKey: waitsFor.playlistKey ?? null,
    row: JSON.stringify(row),
  };
  tx.insert(syncPending)
    .values({ kind, id: row.id, ...values })
    .onConflictDoUpdate({ target: [syncPending.kind, syncPending.id], set: values })
    .run();
};

/**
 * Whether [row] is newer than any change of it waiting in `sync_pending`;
 * a waiting change it beats is dropped.
 */
const beatsPending = (tx: LibraryDatabase, kind: PendingKind, row: SyncRow): boolean => {
  const waiting = pendingRow(tx, kind, row.id);
  if (waiting === undefined) return true;
  const beats = kind === "playlistEntries" ? entryWins(row, waiting) : wins(row, waiting);
  if (!beats) return false;
  unpend(tx, kind, row.id);
  return true;
};

const applySong = (tx: LibraryDatabase, row: SyncSong): boolean => {
  const { accountSongs } = schema;
  const held = tx.select().from(accountSongs).where(eq(accountSongs.recordingKey, row.id)).get();
  if (held !== undefined && !wins(row, held)) return false;
  const values = { song: storedSong(row), ...stamp(row), pushed: true };
  tx.insert(accountSongs)
    .values({ recordingKey: row.id, ...values })
    .onConflictDoUpdate({ target: accountSongs.recordingKey, set: values })
    .run();
  if (row.deleted) {
    resendStarsOf(tx, row.id);
    resendEntriesOf(tx, row.id);
  }
  return true;
};

/**
 * The account removed the song with the recording key [key]: its star, up there without its
 * song, goes up again with it (`starRows`), or a phone that never had the song could show no
 * favorite. A phone that has its file sends it, and the one that last changed the star.
 */
const resendStarsOf = (tx: LibraryDatabase, key: string): void =>
  resendStars(
    tx,
    tx
      .all<{ songId: number }>(
        sql`SELECT f.song_id AS "songId" FROM tracks AS t JOIN song_files AS f ON f.track_id = t.id
            JOIN song_stars AS s ON s.song_id = f.song_id
          WHERE t.recording_key = ${key}
            AND (t.path IS NOT NULL OR s.phone_id = ${selectPhoneId(tx)})`,
      )
      .map((file) => file.songId),
  );

/**
 * As `resendStarsOf`, for the playlist entries of the file here with the recording key [key]:
 * they go up again carrying their song (`leftSong`), or a phone without it, the one that removed
 * it included, waits for it and never shows an entry added meanwhile. Stamped just after their
 * last change, so what another phone did with them wins.
 */
const resendEntriesOf = (tx: LibraryDatabase, key: string): void => {
  const { playlistItems, playlists, tracks } = schema;
  tx.update(playlistItems)
    .set(stampedOnItsOwn(playlistItems))
    .where(
      and(
        inArray(
          playlistItems.trackId,
          tx
            .select({ id: tracks.id })
            .from(tracks)
            .where(and(eq(tracks.recordingKey, key), hasFile)),
        ),
        eq(playlistItems.deleted, false),
        // A collaborative playlist's entry carries its song's fields already.
        inArray(
          playlistItems.playlistId,
          tx
            .select({ id: playlists.id })
            .from(playlists)
            .where(sql`${playlists.syncId} NOT IN (SELECT playlist_sync_id FROM collaborations)`),
        ),
      ),
    )
    .run();
};

const applyPlaylist = (
  tx: LibraryDatabase,
  row: SyncPlaylist,
  now: number,
  place: Placing,
): boolean => {
  const { playlists } = schema;
  const held = tx.select().from(playlists).where(eq(playlists.syncId, row.id)).get();
  if (held !== undefined && !wins(row, held)) return false;
  if (held !== undefined && place.collaborativeIds.has(held.id) && row.phoneId !== place.phoneId)
    place.changedElsewhere.add(held.id);
  const live = row.deleted ? {} : { name: row.name };
  // A delete held for Undo keeps the playlist hidden, its changes applied under it; deleted on
  // another device, there is nothing left to hold.
  const hidden = held?.deleted === true && isHeld(tx, held.id);
  if (hidden && row.deleted) releaseHeld(tx, held.id);
  if (held !== undefined) {
    tx.update(playlists)
      .set({
        ...live,
        ...stamp(row),
        ...(hidden ? { deleted: true } : {}),
        pushed: true,
        updatedAt: now,
      })
      .where(eq(playlists.id, held.id))
      .run();
  } else {
    tx.insert(playlists)
      .values({
        syncId: row.id,
        name: row.deleted ? "" : row.name,
        createdAt: row.deleted ? row.changedAt : row.createdAt,
        updatedAt: now,
        ...stamp(row),
        pushed: true,
      })
      .run();
  }
  return true;
};

/**
 * Where a pulled Library entry ([row], of a song with the recording key [songId]) lands
 * here: the Track the key names, or for a collaborative playlist's entry the one Core's
 * `collaborativeEntryMatcher` finds by its fields, else the song streamed or searched for
 * (an entry it carries no title for waits for its Track, as any other); and the entry as the
 * account holds it, kept for a collaborative playlist so it goes up as it came.
 */
const placeLibraryEntry = (
  row: Extract<SyncPlaylistEntry, { readonly playlistId: string }>,
  songId: string,
  place: Placing,
): {
  readonly trackId: number | null | undefined;
  readonly ytSong: string | null;
  readonly libraryEntry: string | null;
} => {
  if (!place.collaborative.has(row.playlistId)) {
    return { trackId: place.trackIds.get(songId), ytSong: null, libraryEntry: null };
  }
  const entry: CollaborativeLibraryEntry = {
    songId,
    title: row.title ?? null,
    credit: row.credit ?? null,
    album: row.album ?? null,
    durationMs: row.durationMs ?? null,
    videoId: row.videoId ?? null,
  };
  const libraryEntry = JSON.stringify(entry);
  const match = place.match(entry);
  if (match === null) return { trackId: place.trackIds.get(songId), ytSong: null, libraryEntry };
  if (match.source === "library") return { trackId: match.track.id, ytSong: null, libraryEntry };
  return { trackId: null, ytSong: writeEntrySong(match), libraryEntry };
};

/**
 * Applies a pulled entry; true when it changed the phone's. A live entry it
 * places adds its playlist to [placed], for `keepOneEntryPerSong`.
 */
const applyEntry = (
  tx: LibraryDatabase,
  row: SyncPlaylistEntry,
  place: Placing,
  placed: Set<number>,
): boolean => {
  const { playlists, playlistItems } = schema;
  if (!beatsPending(tx, "playlistEntries", row)) return false;
  const held = tx.select().from(playlistItems).where(eq(playlistItems.syncId, row.id)).get();
  if (held !== undefined && !entryWins(row, held)) {
    // The device's own entry back from the service, which wrote who added it: the page
    // shows the initial at once.
    const addedBy = "addedBy" in row ? row.addedBy : undefined;
    if (typeof addedBy !== "string" || held.addedBy !== null) return false;
    tx.update(playlistItems).set({ addedBy }).where(eq(playlistItems.id, held.id)).run();
    return true;
  }
  const elsewhere = (playlistId: number): void => {
    if (place.collaborativeIds.has(playlistId) && row.phoneId !== place.phoneId)
      place.changedElsewhere.add(playlistId);
  };
  if (row.deleted && !("removedAt" in row && typeof row.removedAt === "number")) {
    if (held === undefined) return false;
    tx.update(playlistItems)
      .set({ ...stamp(row), removedAt: null, pushed: true })
      .where(eq(playlistItems.id, held.id))
      .run();
    elsewhere(held.playlistId);
    return true;
  }
  if (!("playlistId" in row)) return false;
  const playlist = tx
    .select({ id: playlists.id })
    .from(playlists)
    .where(eq(playlists.syncId, row.playlistId))
    .get();
  const song =
    row.songId === null
      ? { trackId: null, ytSong: row.ytSong, libraryEntry: null }
      : placeLibraryEntry(row, row.songId, place);
  const { trackId } = song;
  // Removed there under a key no song here has (retagged here since, or gone): the entry leaves
  // with the song it has here, as nothing would come to wait for.
  if (held !== undefined && row.deleted && trackId === undefined) {
    tx.update(playlistItems)
      .set({ ...stamp(row), removedAt: row.removedAt ?? null, pushed: true })
      .where(eq(playlistItems.id, held.id))
      .run();
    elsewhere(held.playlistId);
    return true;
  }
  if (playlist === undefined || trackId === undefined) {
    pend(tx, "playlistEntries", row, {
      songKey: trackId === undefined ? row.songId : null,
      playlistKey: playlist === undefined ? row.playlistId : null,
    });
    return false;
  }
  const values = {
    playlistId: playlist.id,
    trackId,
    ytSong: trackId === null ? song.ytSong : null,
    matchTitle: storedMatchTitle(trackId === null ? song.ytSong : null),
    libraryEntry: song.libraryEntry,
    ...(row.addedBy === undefined ? {} : { addedBy: row.addedBy }),
    removedAt: row.removedAt ?? null,
    restoredAt: row.restoredAt ?? null,
    orderKey: row.orderKey,
    addedAt: row.addedAt,
    ...stamp(row),
    pushed: true,
  };
  elsewhere(playlist.id);
  if (held !== undefined) {
    tx.update(playlistItems).set(values).where(eq(playlistItems.id, held.id)).run();
  } else {
    tx.insert(playlistItems)
      .values({ syncId: row.id, ...values })
      .run();
  }
  if (!row.deleted) placed.add(playlist.id);
  return true;
};

/**
 * Removes, from the [playlists] given (local ids), each entry of a song the
 * playlist already holds (Core's `duplicatePlaylistEntries`): the one added
 * later goes, as a removal that skips the Graveyard and goes up.
 */
export const keepOneEntryPerSong = (
  tx: LibraryDatabase,
  playlists: ReadonlySet<number>,
  now: number,
): void => {
  if (playlists.size === 0) return;
  const { playlistItems, tracks } = schema;
  const entries = tx
    .select({
      id: playlistItems.id,
      syncId: playlistItems.syncId,
      playlistId: playlistItems.playlistId,
      addedAt: playlistItems.addedAt,
      songId: tracks.recordingKey,
      ytSong: playlistItems.ytSong,
      libraryEntry: playlistItems.libraryEntry,
    })
    .from(playlistItems)
    .leftJoin(tracks, eq(playlistItems.trackId, tracks.id))
    .where(and(inArray(playlistItems.playlistId, [...playlists]), eq(playlistItems.deleted, false)))
    .all()
    .map((row) => {
      // A collaborative playlist's Library entry is compared by the fields it carries.
      const kept = readLibraryEntry(row.libraryEntry);
      return {
        local: row.id,
        id: row.syncId,
        playlistId: String(row.playlistId),
        addedAt: row.addedAt,
        deleted: false,
        song: playlistEntrySong(
          kept === null ? { songId: row.songId, ytSong: row.ytSong } : { ...kept, ytSong: null },
        ),
      };
    });
  const gone = duplicatePlaylistEntries(entries).map((entry) => entry.local);
  for (const ids of chunks(gone)) {
    tx.update(playlistItems)
      .set({ deleted: true, removedAt: null, ...stamped(playlistItems, now) })
      .where(inArray(playlistItems.id, ids))
      .run();
  }
};

/** Whether two changes carry one stamp: a star's move sends the id it leaves and the one it takes so. */
const alike = (
  a: Pick<SyncRow, "changedAt" | "phoneId">,
  b: Pick<SyncRow, "changedAt" | "phoneId"> | undefined,
): boolean => a.changedAt === b?.changedAt && a.phoneId === b.phoneId;

/**
 * A star from the account, on its song (`stars.ts`): the song of the phone's Track of its
 * recording key, else the song its id names (`songOfFavoriteId`), else the song it carries,
 * linked (Core's `linkSong`), so a file of it this phone has or downloads later is that song.
 * A Library favorite of a song this phone has nothing of waits in `sync_pending` until it
 * has. Kept when newer than the song's star, the older one's id leaving the account when it's
 * another (one star, one id). A removal reaches the star only under the id the account holds it
 * under, or it goes up under now, or under the song's key while the star is still under the `yt:`
 * id it leaves for one (`starFiled`); under any other it waits until it does.
 */
const applyFavorite = (
  tx: LibraryDatabase,
  row: SyncFavorite,
  trackIds: ReadonlyMap<string, number>,
): boolean => {
  if (!beatsPending(tx, "favorites", row)) return false;
  const trackId = trackIds.get(row.id);
  const yt = parseTrackId(row.id)?.kind === "yt";
  let songId = trackId === undefined ? songOfFavoriteId(tx, row.id) : songOfTrack(tx, trackId);
  if (songId === null && !row.deleted && row.ytSong != null) {
    const song = readPlaylistEntrySong(row.ytSong);
    if (song !== null && song.source !== "unavailable")
      songId = linkFavoriteSong(tx, { id: row.id, song });
  }
  // A Library favorite of a song this phone knows nothing of waits for it.
  if (songId === null) {
    if (!yt) pend(tx, "favorites", row, { songKey: row.id });
    return false;
  }
  const t = schema.songStars;
  const held = tx.select().from(t).where(eq(t.songId, songId)).get();
  // A star that moved to another id (a download, a retag) goes up with the old id's removal,
  // stamped alike: whichever comes first, the song stays starred under the new id.
  const moved =
    held !== undefined &&
    held.deleted &&
    !row.deleted &&
    alike(row, held) &&
    row.id !== held.syncId;
  if (held !== undefined && !wins(row, held) && !moved) {
    if (row.deleted) return false;
    // Changed here since, and never up: it goes up in place of the one the account holds (one
    // under the key of a file here goes up under that).
    if (held.syncId === null && trackId === undefined)
      tx.update(t).set({ syncId: row.id, pushed: false }).where(eq(t.songId, songId)).run();
    // Held under another id: the account has the star under this one too (the song downloaded, or
    // tagged otherwise, on another phone), and it leaves, or it would outlive the song's unstar.
    if (row.id !== held.syncId && (held.deleted || held.syncId !== null))
      removeAccountStar(tx, row.id, held);
    return false;
  }
  const syncId = held?.syncId ?? null;
  // Another id than the one it's held under, or goes up under now (its file's key since a retag).
  const elsewhere =
    row.deleted && syncId !== null && syncId !== row.id && readStarFileKey(tx, songId) !== row.id;
  // Leaving its `yt:` id for the song's key, which another phone starred and unstarred it under.
  const moving = elsewhere && starLeftId(syncId, row.id) !== null && !yt;
  if (elsewhere && !moving) {
    // It waits for the star to go up under that key, unstarred there: a file here may take it, or
    // be about to with the account's songs (`claimAccountSongsSteps`). Stamped as the star is, the
    // star only left that key: nothing to wait for.
    if (!yt && !alike(row, held)) pend(tx, "favorites", row, { songKey: row.id });
    return false;
  }
  // The star moved to that key and back: stamped alike, it isn't the listener's unstar.
  if (row.deleted && syncId !== row.id && alike(row, held)) return false;
  const values = {
    ...(row.deleted ? {} : { addedAt: row.addedAt }),
    ...stamp(row),
    // One moving still goes up, unstarred under the `yt:` id it leaves as well.
    pushed: !moving,
    syncId: moving ? syncId : row.id,
  };
  // The id it was held under leaves the account, as above.
  if (!row.deleted && syncId !== null && syncId !== row.id && !moved)
    removeAccountStar(tx, syncId, row);
  if (held !== undefined) tx.update(t).set(values).where(eq(t.songId, songId)).run();
  else
    tx.insert(t)
      .values({ songId, addedAt: row.changedAt, ...values })
      .run();
  // An unstar of a song never starred here is kept, as a merge may bring it a star, and shows nothing.
  if (row.deleted && held === undefined) return false;
  // On a phone with the song's file, it goes up again under a file's key (`starFiled`): one held
  // under its Track's key is already.
  if (!row.deleted && trackId === undefined) starFiled(tx, songId);
  return true;
};

/**
 * A dislike from the account: a YT Music song's is kept as it comes, a
 * Library song's under the phone's Track of its recording key, waiting in
 * `sync_pending` until the phone has one.
 */
const applyDislike = (
  tx: LibraryDatabase,
  row: SyncDislike,
  trackIds: ReadonlyMap<string, number>,
): boolean => {
  const { dislikes } = schema;
  if (!beatsPending(tx, "dislikes", row)) return false;
  const trackId = trackIds.get(row.id);
  if (trackId === undefined && parseTrackId(row.id)?.kind !== "yt") {
    pend(tx, "dislikes", row, { songKey: row.id });
    return false;
  }
  const songKey = trackId === undefined ? row.id : String(trackId);
  const held = tx.select().from(dislikes).where(eq(dislikes.songKey, songKey)).get();
  if (held !== undefined && !wins(row, held)) return false;
  if (row.deleted) {
    // A removal of a dislike this phone never had has nothing to remove.
    if (held === undefined) return false;
    tx.update(dislikes)
      .set({ ...stamp(row), pushed: true })
      .where(eq(dislikes.songKey, songKey))
      .run();
    return true;
  }
  const values = {
    title: row.title,
    artists: row.artists,
    durationMs: row.durationMs,
    dislikedAt: row.dislikedAt,
    ...stamp(row),
    pushed: true,
  };
  tx.insert(dislikes)
    .values({ songKey, ...values })
    .onConflictDoUpdate({ target: dislikes.songKey, set: values })
    .run();
  return true;
};

/** What `settleMarks` stamps on the mark it removes, deleted until the next push. */
type Removed = ReturnType<typeof settleMarks>["removal"] & { deleted: boolean; pushed: boolean };

/**
 * Settles the songs a pull left both starred and disliked (a star set on
 * one device, a dislike on another): the later mark stays (Core's
 * `settleMarks`), and the other is removed with a stamp every device gives
 * it alike, which goes up with the next push. A song's star meets the dislike
 * kept under one of its files' Track id, or under one of its videos.
 */
const settlePulledMarks = (tx: LibraryDatabase, changed: Changed): void => {
  if (!changed.favorites && !changed.dislikes) return;
  const both = selectStarredDislikes(tx);
  const { dislikes, songStars } = schema;
  const unstarred = new Set<number>();
  const gone = new Set<string>();
  for (const marks of both) {
    if (unstarred.has(marks.songId) || gone.has(marks.songKey)) continue;
    const { removed, removal } = settleMarks(
      { changedAt: marks.starredAt, phoneId: marks.starredBy },
      { changedAt: marks.dislikedAt, phoneId: marks.dislikedBy },
    );
    const values: Removed = { ...removal, deleted: true, pushed: false };
    if (removed === "favorite") {
      tx.update(songStars).set(values).where(eq(songStars.songId, marks.songId)).run();
      unstarred.add(marks.songId);
      changed.favorites = true;
    } else {
      tx.update(dislikes).set(values).where(eq(dislikes.songKey, marks.songKey)).run();
      gone.add(marks.songKey);
      changed.dislikes = true;
    }
  }
};

/**
 * Settles a starred song kept under a recording key this phone has no Track of
 * against a Library song's dislike of that key, which waits in `sync_pending`
 * while the phone has no Track of it: the later mark stays (`settleMarks`). A
 * removed star goes up with the next push; a removed dislike waits as a
 * removal, so a Track of the key brought back isn't disliked. The phone with
 * the file pushes the dislike's removal.
 */
const settleWaitingDislikes = (tx: LibraryDatabase, changed: Changed): void => {
  const both = tx.all<{ songId: number; starredAt: number; starredBy: string; row: string }>(
    sql`SELECT s.song_id AS "songId", s.changed_at AS "starredAt", s.phone_id AS "starredBy",
        p.row AS "row"
      FROM sync_pending AS p
      JOIN song_aliases AS a ON a.alias = 'k:' || p.id
      JOIN song_stars AS s ON s.song_id = a.song_id
      WHERE p.kind = 'dislikes' AND NOT s.deleted AND json_extract(p.row, '$.deleted') = 0`,
  );
  const unstarred = new Set<number>();
  for (const marks of both) {
    if (unstarred.has(marks.songId)) continue;
    const dislike = JSON.parse(marks.row) as SyncDislike;
    const { removed, removal } = settleMarks(
      { changedAt: marks.starredAt, phoneId: marks.starredBy },
      { changedAt: dislike.changedAt, phoneId: dislike.phoneId },
    );
    if (removed === "favorite") {
      tx.update(schema.songStars)
        .set({ ...removal, deleted: true, pushed: false })
        .where(eq(schema.songStars.songId, marks.songId))
        .run();
      unstarred.add(marks.songId);
      changed.favorites = true;
    } else {
      const removedDislike: SyncDislike = { ...dislike, ...removal, deleted: true };
      pend(tx, "dislikes", removedDislike, { songKey: dislike.id });
    }
  }
};

/** The tables whose synced rows are kept by their id alone, and that id's column. */
type IdTable =
  | { readonly table: typeof schema.follows; readonly field: "key" }
  | { readonly table: typeof schema.hiddenFollowReleases; readonly field: "key" }
  | { readonly table: typeof schema.notifiedFollowShows; readonly field: "id" }
  | { readonly table: typeof schema.dismissedFollowSuggestions; readonly field: "key" };

/**
 * A follow, hidden release, notified show or dismissed follow suggestion:
 * a row kept by its id, with [fields] its own columns (none for a
 * tombstone, which keeps the ones the phone has).
 */
const applyIdRow = (
  tx: LibraryDatabase,
  row: SyncRow,
  into: IdTable,
  fields: Readonly<Record<string, unknown>> = {},
): boolean => {
  const id = into.field === "key" ? into.table.key : into.table.id;
  const held = tx.select().from(into.table).where(eq(id, row.id)).get();
  if (held !== undefined && !wins(row, held)) return false;
  // A removal of a row this phone never had has nothing to remove.
  if (row.deleted && held === undefined) return false;
  const values = { ...fields, ...stamp(row), pushed: true };
  if (held !== undefined) {
    tx.update(into.table).set(values).where(eq(id, row.id)).run();
  } else {
    tx.insert(into.table)
      .values({ [into.field]: row.id, ...values } as typeof into.table.$inferInsert)
      .run();
  }
  return true;
};

/** A follow's columns besides its key; none for an unfollow. */
const followFields = (row: SyncFollow) =>
  row.deleted
    ? {}
    : {
        name: row.name,
        level: row.level,
        followedAt: row.followedAt,
        deezerId: row.deezerId,
        ytBrowseId: row.ytBrowseId,
      };

/** A dismissed follow suggestion's columns besides its key; none for its Undo. */
const dismissalFields = (row: SyncDismissedSuggestion) =>
  row.deleted ? {} : { dismissedAt: row.dismissedAt };

const applyPreference = (
  tx: LibraryDatabase,
  row: SyncPreference,
): { key: string; value: string | null } | null => {
  if (!syncsPreference(row.id)) return null;
  const { preferenceChanges } = schema;
  const held = tx.select().from(preferenceChanges).where(eq(preferenceChanges.key, row.id)).get();
  if (held !== undefined && !wins(row, { ...held, deleted: false })) return null;
  const values = { changedAt: row.changedAt, phoneId: row.phoneId, pushed: true };
  tx.insert(preferenceChanges)
    .values({ key: row.id, ...values })
    .onConflictDoUpdate({ target: preferenceChanges.key, set: values })
    .run();
  return { key: row.id, value: row.deleted ? null : row.value };
};

/** A pulled saved Look, merged with this phone's stamp of it; the Look when it wins. */
const applyLook = (tx: LibraryDatabase, row: SyncLook): SyncLook | null => {
  const { lookChanges } = schema;
  const held = tx.select().from(lookChanges).where(eq(lookChanges.id, row.id)).get();
  // The account has the pulled Look, whichever wins here.
  const published = !row.deleted && row.published;
  if (held !== undefined && !wins(row, held)) {
    tx.update(lookChanges).set({ published }).where(eq(lookChanges.id, row.id)).run();
    return null;
  }
  const values = {
    changedAt: row.changedAt,
    phoneId: row.phoneId,
    deleted: row.deleted,
    pushed: true,
    published,
  };
  tx.insert(lookChanges)
    .values({ id: row.id, ...values })
    .onConflictDoUpdate({ target: lookChanges.id, set: values })
    .run();
  return row;
};

/**
 * A pulled playlist play's context on this phone. Playlist numbers differ
 * between phones, so the play names its playlist by sync id; one that names
 * none (a Wave from before it did) or a playlist this phone lacks keeps no
 * playlist, and counts for none.
 */
const playlistContext = (
  tx: LibraryDatabase,
  row: SyncPlayRow,
  playlists?: ReadonlyMap<string, string>,
): string | null => {
  if (row.contextPlaylistId == null) return null;
  if (playlists !== undefined) return playlists.get(row.contextPlaylistId) ?? null;
  const playlist = tx
    .select({ id: schema.playlists.id })
    .from(schema.playlists)
    .where(eq(schema.playlists.syncId, row.contextPlaylistId))
    .get();
  return playlist === undefined ? null : String(playlist.id);
};

/**
 * A play's removal from the account, or its Undo; true when a play here left the history or
 * came back (the table's triggers mark it). One whose play isn't here yet is kept for it, and
 * so is an Undo of a removal this phone never had, so a change made here later is stamped
 * after it.
 */
const applyPlayRemoval = (tx: LibraryDatabase, row: SyncPlayRemoval): boolean => {
  const { playRemovals, playEvents } = schema;
  const held = tx.select().from(playRemovals).where(eq(playRemovals.playId, row.id)).get();
  if (held !== undefined && !wins(row, held)) return false;
  const values = { ...stamp(row), pushed: true };
  tx.insert(playRemovals)
    .values({ playId: row.id, ...values })
    .onConflictDoUpdate({ target: playRemovals.playId, set: values })
    .run();
  if ((held === undefined || held.deleted) === row.deleted) return false;
  const play = tx
    .select({ id: playEvents.id })
    .from(playEvents)
    .where(eq(playEvents.syncId, row.id))
    .get();
  return play !== undefined;
};

const applyPlay = (
  tx: LibraryDatabase,
  row: SyncPlayRow,
  trackIds: ReadonlyMap<string, number>,
  splitter: () => Splitter,
): boolean => {
  const { playEvents } = schema;
  const held = tx
    .select({
      id: playEvents.id,
      source: playEvents.source,
      startedAt: playEvents.startedAt,
      importedFrom: playEvents.importedFrom,
      ongoing: playEvents.ongoing,
    })
    .from(playEvents)
    .where(eq(playEvents.syncId, row.id))
    .get();
  if (held !== undefined) {
    // A verified car trip can be reissued under the original play ids (#2965). Only
    // correct the device of the same finished phone play. Its listening stays local.
    const creditCar =
      row.source === "auto" &&
      held.source === "phone" &&
      held.startedAt === row.startedAt &&
      !held.ongoing &&
      row.importedFrom === null &&
      (held.importedFrom === null ||
        (held.importedFrom === "streamed-counter" &&
          row.videoId != null &&
          row.id.startsWith(STREAM_IMPORT_PREFIX)));
    tx.update(playEvents)
      .set(creditCar ? { pushed: true, source: "auto" } : { pushed: true })
      .where(eq(playEvents.id, held.id))
      .run();
    unpend(tx, "plays", row.id);
    return creditCar;
  }
  const values = pulledPlayValues(tx, row, trackIds, splitter);
  if (values === null) {
    pend(tx, "plays", row, { songKey: row.songId });
    return false;
  }
  unpend(tx, "plays", row.id);
  tx.insert(playEvents).values(values).run();
  return true;
};

const pulledPlayValues = (
  tx: LibraryDatabase,
  row: SyncPlayRow,
  trackIds: ReadonlyMap<string, number>,
  splitter: () => Splitter,
  playlists?: ReadonlyMap<string, string>,
) => {
  // Keep a stream's video identity even when its file is here, just as a
  // locally recorded stream does. History resolves its current Library song.
  const videoId = row.videoId ?? null;
  const trackId = videoId === null ? trackIds.get(row.songId) : undefined;
  if (trackId === undefined && videoId === null && row.snapshot == null) return null;
  const song =
    trackId === undefined || row.snapshot != null
      ? undefined
      : trackQuery(tx).where(eq(schema.tracks.id, trackId)).get();
  const snapshot: PlaySnapshot | null =
    row.snapshot === null || row.snapshot === undefined
      ? song === undefined
        ? null
        : {
            title: song.title,
            artist: song.artist,
            album: song.album,
            artworkPath: song.artworkPath,
            thumbPath: song.thumbPath,
          }
      : {
          title: row.snapshot.title,
          artist: row.snapshot.artist,
          album: row.snapshot.album,
          artworkPath: null,
          thumbPath: null,
          artworkUrl: remoteCover(row.snapshot.artworkPath) ?? remoteCover(row.snapshot.thumbPath),
        };
  const streamedSong: YtAlbumSong | null =
    videoId === null
      ? null
      : {
          videoId,
          title: snapshot?.title ?? UNKNOWN_SONG_TITLE,
          artists: splitter()(snapshot?.artist ?? ""),
          album: snapshot?.album ?? null,
          artworkUrl: snapshot?.artworkUrl ?? null,
          durationMs: row.durationMs,
          explicit: false,
          albumId: null,
        };
  return {
    trackId: trackId ?? null,
    videoId,
    snapshot,
    streamedSong,
    // A file's play takes the file's song (a trigger); the sync links the rest to theirs
    // once the pull is applied (`linkSongsSteps`).
    recordingKey: row.songId,
    syncId: row.id,
    startedAt: row.startedAt,
    listenedMs: row.listenedMs,
    durationMs: row.durationMs,
    endReason: row.endReason,
    counted: row.counted,
    contextType: row.contextType,
    contextId: row.contextType === "playlist" ? playlistContext(tx, row, playlists) : row.contextId,
    source: row.source,
    importedFrom:
      row.videoId != null && row.id.startsWith(STREAM_IMPORT_PREFIX)
        ? "streamed-counter"
        : row.importedFrom,
    ongoing: false,
    // Its removal may have come first (`play_removals`).
    removed: isRemovedPlay(row.id),
    pushed: true,
  } as const;
};

/**
 * [rows] applied as `applyPlay` applies each, their lookups and their inserts one statement each.
 * Runs of new plays are written together; a play already here, one that waits, or one named twice
 * goes through `applyPlay` in its place, so every row lands in the page's order.
 */
const applyPlays = (
  tx: LibraryDatabase,
  rows: readonly SyncPlayRow[],
  trackIds: ReadonlyMap<string, number>,
  splitter: () => Splitter,
): boolean => {
  const { playEvents } = schema;
  let changed = false;
  if (rows.length <= 4 || new Set(rows.map((row) => row.id)).size !== rows.length) {
    for (const row of rows) if (applyPlay(tx, row, trackIds, splitter)) changed = true;
    return changed;
  }
  const ids = JSON.stringify(rows.map((row) => row.id));
  const held = new Map(
    tx
      .all<{
        syncId: string;
        id: number;
        source: string;
        startedAt: number;
      }>(
        sql`SELECT p.value AS "syncId", e.id, e.source, e.started_at AS "startedAt"
        FROM json_each(${ids}) AS p CROSS JOIN play_events AS e ON e.sync_id = p.value`,
      )
      .map((row) => [row.syncId, row] as const),
  );
  // Plays this phone sent, back from the account: marked together. One the account may credit
  // to the car goes through `applyPlay`, which checks the rest.
  const mayCreditCar = (row: SyncPlayRow, here: { source: string; startedAt: number }): boolean =>
    row.source === "auto" && here.source === "phone" && here.startedAt === row.startedAt;
  const back = rows.filter((row) => {
    const here = held.get(row.id);
    return here !== undefined && !mayCreditCar(row, here);
  });
  if (back.length > 0) {
    tx.run(
      sql`UPDATE play_events SET pushed = 1 WHERE id IN (SELECT value FROM json_each(${JSON.stringify(
        back.map((row) => held.get(row.id)!.id),
      )}))`,
    );
    tx.run(sql`DELETE FROM sync_pending WHERE kind = 'plays'
      AND id IN (SELECT value FROM json_each(${JSON.stringify(back.map((row) => row.id))}))`);
  }
  const contexts = rows.flatMap((row) =>
    row.contextType === "playlist" && row.contextPlaylistId != null ? [row.contextPlaylistId] : [],
  );
  const playlists = new Map(
    contexts.length === 0
      ? []
      : tx
          .all<{ id: number; syncId: string }>(
            sql`SELECT id, sync_id AS "syncId" FROM playlists
            WHERE sync_id IN (SELECT value FROM json_each(${JSON.stringify(contexts)}))`,
          )
          .map((row) => [row.syncId, String(row.id)] as const),
  );
  let run: NonNullable<ReturnType<typeof pulledPlayValues>>[] = [];
  const write = (): void => {
    if (run.length === 0) return;
    tx.run(sql`DELETE FROM sync_pending WHERE kind = 'plays'
      AND id IN (SELECT value FROM json_each(${JSON.stringify(run.map((play) => play.syncId))}))`);
    tx.insert(playEvents).values(run).run();
    changed = true;
    run = [];
  };
  for (const row of rows) {
    // Without a snapshot the row reads its song's, or waits for it.
    const here = held.get(row.id);
    if (here !== undefined && !mayCreditCar(row, here)) continue;
    if (here !== undefined || row.snapshot == null) {
      write();
      if (applyPlay(tx, row, trackIds, splitter)) changed = true;
      continue;
    }
    run.push(pulledPlayValues(tx, row, trackIds, splitter, playlists)!);
  }
  write();
  return changed;
};

/** Splits a play's artist credit by the Library's artists (Core's `creditSplitter`). */
type Splitter = (credit: string | readonly string[]) => string[];

/** The Library's artist names, which a pulled play's credit is split by. */
const selectArtistNames = (tx: LibraryDatabase): string[] =>
  tx
    .select({ name: schema.artists.name })
    .from(schema.artists)
    .all()
    .map((row) => row.name);

/** A splitter built from [tx]'s artists the first time a play needs one. */
const splitterOf = (tx: LibraryDatabase): (() => Splitter) => {
  let split: Splitter | null = null;
  return () => (split ??= creditSplitter(selectArtistNames(tx)));
};

const applyRows = (
  tx: LibraryDatabase,
  rows: Pick<SyncTables, "playlistEntries" | "favorites" | "plays" | "dislikes">,
  place: Placing,
  changed: Changed,
  now: number,
  splitter: () => Splitter,
): void => {
  const { trackIds } = place;
  const placed = new Set<number>();
  for (const row of rows.playlistEntries) {
    if (applyEntry(tx, row, place, placed)) changed.playlists = true;
  }
  keepOneEntryPerSong(tx, placed, now);
  for (const row of rows.favorites) {
    if (applyFavorite(tx, row, trackIds)) changed.favorites = true;
  }
  for (const row of rows.dislikes) {
    if (applyDislike(tx, row, trackIds)) changed.dislikes = true;
  }
  settlePulledMarks(tx, changed);
  if (changed.favorites || rows.dislikes.length > 0) settleWaitingDislikes(tx, changed);
  for (let i = 0; i < rows.plays.length; i += PULLED_AT_ONCE) {
    const batch = rows.plays.slice(i, i + PULLED_AT_ONCE);
    if (applyPlays(tx, batch, trackIds, splitter)) changed.plays = true;
  }
};

/**
 * Applies a page the account sent: each row merged with the phone's by
 * Core's rules (`mergeRows`, plays by id only), recording keys turned into
 * the phone's Tracks by [trackIds] (`selectAccountTrackIds`). A song left
 * both starred and disliked keeps the later mark (`settleMarks`). Streamed plays
 * and Library plays with snapshots show immediately; other rows whose
 * song or playlist the phone lacks wait in `sync_pending`. A playlist that
 * receives an entry of a song it already holds keeps one of them
 * (`keepOneEntryPerSong`). The page's cursor is kept for the next pull, in
 * the same transaction.
 */
export const applyPulledPage = (
  db: LibraryDatabase,
  page: SyncPullPage,
  trackIds: ReadonlyMap<string, number>,
  now: number,
): PulledChanges =>
  db.transaction((tx) => {
    const changed = applyPulledRows(tx, page, trackIds, now, splitterOf(tx));
    keepCursor(tx, page.cursor);
    return changed;
  });

/** Rows one step of a pulled page's apply applies, in one transaction (#1450). */
const PULLED_AT_ONCE = 25;

/** The recording keys [rows] place their songs by (`selectAccountTrackIds`). */
const songKeys = (rows: SyncTables): string[] => [
  ...markKeys(rows),
  ...rows.plays.map((row) => row.songId),
];

/** Those of `songKeys` that entries, favorites and dislikes name. */
const markKeys = (rows: SyncTables): string[] => [
  ...rows.playlistEntries.flatMap((row) =>
    "playlistId" in row && row.songId !== null ? [row.songId] : [],
  ),
  ...rows.favorites.map((row) => row.id),
  ...rows.dislikes.map((row) => row.id),
];

/**
 * The Track each key [rows] name is: the one with the key, else, for an entry, favorite or
 * dislike, the file here of the same song under another key (`selectSharedSongFiles`). A play
 * finds its song by itself (`linkSongsSteps`).
 */
const selectRowTrackIds = (db: LibraryDatabase, rows: SyncTables): Map<string, number> => {
  const keys = songKeys(rows);
  if (keys.length === 0) return new Map();
  const trackIds = selectAccountTrackIds(db, keys);
  const without = markKeys(rows).filter((key) => !trackIds.has(key));
  return new Map([...trackIds, ...selectSharedSongFiles(db, without)]);
};

/**
 * Whether [plays] hold a streamed one this phone lacks, whose credit is split by the Library's
 * artists. After a push the service sends the phone's own plays back, and those need none of it.
 */
const hasNewStreams = (db: LibraryDatabase, plays: readonly SyncPlayRow[]): boolean => {
  const streams = plays.flatMap((play) => (play.videoId == null ? [] : [play.id]));
  if (streams.length === 0) return false;
  return (
    db.all(sql`SELECT 1 FROM json_each(${JSON.stringify(streams)}) AS p
      WHERE NOT EXISTS (SELECT 1 FROM play_events WHERE sync_id = p.value) LIMIT 1`).length > 0
  );
};

/**
 * `applyPulledPage` as steps for work that runs in slices (#1450): the page applied
 * `PULLED_AT_ONCE` rows a step (Core's `pullPagePieces`), each piece one transaction that
 * reads only the Tracks its rows name, and the page's cursor kept with the last piece. A sync
 * stopped between pieces pulls the page again; the pieces applied by then merge as no change.
 * [applied] gets what each piece changed once it's committed.
 */
export function* applyPulledPageSteps(
  db: LibraryDatabase,
  page: SyncPullPage,
  now: number,
  applied: (changes: PulledChanges) => void,
): Generator<void, void> {
  let split: Splitter | null = null;
  if (hasNewStreams(db, page.plays)) {
    const names = selectArtistNames(db);
    yield;
    split = yield* creditSplitterSteps(names);
  }
  // Once a page, should a play held above be gone by the time its piece is applied.
  const splitter = () => (split ??= splitterOf(db)());
  for (const piece of pullPagePieces(page, PULLED_AT_ONCE)) {
    yield;
    const changes = db.transaction((tx) => {
      const trackIds = selectRowTrackIds(tx, piece.rows);
      const changed = applyPulledRows(tx, piece.rows, trackIds, now, splitter);
      if (piece.cursor !== null) keepCursor(tx, piece.cursor);
      return changed;
    });
    applied(changes);
  }
}

/** Keeps [cursor] for the next pull. */
const keepCursor = (tx: LibraryDatabase, cursor: string): void => {
  tx.update(schema.syncState).set({ cursor }).where(eq(schema.syncState.id, 1)).run();
};

/** Applies pulled [rows] (`applyPulledPage`), the cursor aside. */
const applyPulledRows = (
  tx: LibraryDatabase,
  rows: SyncTables,
  trackIds: ReadonlyMap<string, number>,
  now: number,
  splitter: () => Splitter,
): Changed => {
  const changed = nothingChanged();
  const place = placing(tx, trackIds, rows.playlistEntries);
  for (const row of rows.songs) {
    if (applySong(tx, row)) changed.songs = true;
  }
  if (changed.songs) oweSongList(tx);
  for (const row of rows.playlists) {
    if (applyPlaylist(tx, row, now, place)) changed.playlists = true;
  }
  // Before the plays, so one already removed never counts.
  for (const row of rows.playRemovals) {
    if (applyPlayRemoval(tx, row)) changed.playRemovals = true;
  }
  applyRows(tx, rows, place, changed, now, splitter);
  markUnseen(tx, place);
  for (const row of rows.preferences) {
    const applied = applyPreference(tx, row);
    if (applied !== null) changed.preferences.push(applied);
  }
  for (const row of rows.looks) {
    const applied = applyLook(tx, row);
    if (applied !== null) changed.looks.push(applied);
  }
  for (const row of rows.follows) {
    if (applyIdRow(tx, row, { table: schema.follows, field: "key" }, followFields(row))) {
      changed.follows = true;
    }
  }
  for (const row of rows.hiddenReleases) {
    if (applyIdRow(tx, row, { table: schema.hiddenFollowReleases, field: "key" })) {
      changed.follows = true;
    }
  }
  for (const row of rows.notifiedShows) {
    if (applyIdRow(tx, row, { table: schema.notifiedFollowShows, field: "id" })) {
      changed.follows = true;
    }
  }
  for (const row of rows.dismissedSuggestions) {
    const into = { table: schema.dismissedFollowSuggestions, field: "key" } as const;
    if (applyIdRow(tx, row, into, dismissalFields(row))) changed.dismissedSuggestions = true;
  }
  return changed;
};

/** The songs waiting rows name that a file here is under another key (`selectSharedSongFiles`). */
function* sharedPendingKeysSteps(db: LibraryDatabase): Generator<void, string[]> {
  const waiting = db
    .all<{ key: string }>(
      sql`SELECT DISTINCT p.song_key AS "key" FROM sync_pending AS p
        JOIN account_songs AS a ON a.recording_key = p.song_key AND NOT a.deleted
        WHERE p.kind <> 'plays'
          AND NOT EXISTS (SELECT 1 FROM tracks AS t WHERE t.recording_key = p.song_key)`,
    )
    .map((row) => row.key);
  const shared: string[] = [];
  for (let start = 0; start < waiting.length; start += PULLED_AT_ONCE) {
    yield;
    shared.push(...selectSharedSongFiles(db, waiting.slice(start, start + PULLED_AT_ONCE)).keys());
  }
  return shared;
}

/**
 * The rows waiting in `sync_pending` whose song and playlist the phone now has: its Track, or for
 * a favorite the song alone, known by its key since before it left the Library; [shared] are
 * songs it has under another key.
 */
const isReady = (tx: LibraryDatabase, shared: readonly string[] = []): SQL | undefined => {
  const { syncPending, tracks, playlists } = schema;
  return and(
    or(
      isNull(syncPending.songKey),
      inArray(syncPending.songKey, tx.select({ key: tracks.recordingKey }).from(tracks)),
      and(
        eq(syncPending.kind, "favorites"),
        sql`${recordingKeyAlias("")} || ${syncPending.songKey} IN (SELECT alias FROM song_aliases)`,
      ),
      sql`${syncPending.kind} <> 'plays' AND ${syncPending.songKey} IN
        (SELECT value FROM json_each(${JSON.stringify(shared)}))`,
      // A collaborative playlist's entry finds its song by its fields, or streams.
      and(
        eq(syncPending.kind, "playlistEntries"),
        inArray(
          sql`json_extract(${syncPending.row}, '$.playlistId')`,
          tx.select({ id: schema.collaborations.playlistSyncId }).from(schema.collaborations),
        ),
      ),
    ),
    or(
      isNull(syncPending.playlistKey),
      inArray(syncPending.playlistKey, tx.select({ key: playlists.syncId }).from(playlists)),
    ),
  );
};

/** The waiting rows [ready], taken out of `sync_pending` and grouped by table. */
const pendingRows = (
  tx: LibraryDatabase,
  ready: readonly { readonly kind: string; readonly id: string; readonly row: string }[],
) => {
  const rows = {
    playlistEntries: [] as SyncPlaylistEntry[],
    favorites: [] as SyncFavorite[],
    plays: [] as SyncPlayRow[],
    dislikes: [] as SyncDislike[],
  };
  for (const row of ready) {
    unpend(tx, row.kind as PendingKind, row.id);
    (rows[row.kind as PendingKind] as unknown[]).push(JSON.parse(row.row));
  }
  return rows;
};

/**
 * Applies the rows waiting in `sync_pending` whose song and playlist the
 * phone now has (a scan found the file, the playlist came in a later page).
 */
export const applyPending = (
  db: LibraryDatabase,
  trackIds: ReadonlyMap<string, number>,
  now: number = Date.now(),
): PulledChanges => {
  const { syncPending } = schema;
  return db.transaction((tx) => {
    const ready = tx.select().from(syncPending).where(isReady(tx)).all();
    const rows = pendingRows(tx, ready);
    const changed = nothingChanged();
    const place = placing(tx, trackIds, rows.playlistEntries);
    applyRows(tx, rows, place, changed, now, splitterOf(tx));
    markUnseen(tx, place);
    // A snapshot-only Library play is already visible; attach it once its
    // account song or file arrives, keeping its play id and display snapshot.
    const detached = tx
      .selectDistinct({ key: schema.playEvents.recordingKey })
      .from(schema.playEvents)
      .where(and(isNull(schema.playEvents.trackId), isNull(schema.playEvents.videoId)))
      .all();
    for (const { key } of detached) {
      const trackId = key === null ? undefined : trackIds.get(key);
      if (trackId === undefined || key === null) continue;
      tx.update(schema.playEvents)
        .set({ trackId })
        .where(
          and(
            eq(schema.playEvents.recordingKey, key),
            isNull(schema.playEvents.trackId),
            isNull(schema.playEvents.videoId),
          ),
        )
        .run();
      changed.plays = true;
    }
    return changed;
  });
};

/** Waiting rows one step of `applyPendingSteps` reads, and how many it applies a step. */
const PENDING_READ_AT_ONCE = 250;
const PENDING_AT_ONCE = 15;
/**
 * Detached plays one step attaches to their songs: fewer, as each one's new song runs the play
 * totals' triggers, which no statement count shows.
 */
const ATTACHED_AT_ONCE = 10;

/**
 * `applyPending` as steps for work that runs in slices (#1450): the ready rows read a few
 * hundred a step in their key's order and applied `PENDING_AT_ONCE` a step, each piece one
 * transaction that reads only the Tracks its rows name; then the detached plays attached the
 * same way. [applied] gets what each piece changed once it's committed.
 */
export function* applyPendingSteps(
  db: LibraryDatabase,
  now: number,
  applied: (changes: PulledChanges) => void,
): Generator<void, void> {
  const { syncPending, playEvents } = schema;
  const shared = yield* sharedPendingKeysSteps(db);
  yield;
  for (let after: { kind: string; id: string } | null = null; ;) {
    const ready: (typeof syncPending.$inferSelect)[] = db
      .select()
      .from(syncPending)
      .where(
        and(
          isReady(db, shared),
          after === null
            ? undefined
            : sql`(${syncPending.kind}, ${syncPending.id}) > (${after.kind}, ${after.id})`,
        ),
      )
      .orderBy(asc(syncPending.kind), asc(syncPending.id))
      .limit(PENDING_READ_AT_ONCE)
      .all();
    for (let start = 0; start < ready.length; start += PENDING_AT_ONCE) {
      yield;
      const piece = ready.slice(start, start + PENDING_AT_ONCE);
      applied(
        db.transaction((tx) => {
          const rows = pendingRows(tx, piece);
          const changed = nothingChanged();
          const trackIds = selectRowTrackIds(tx, { ...EMPTY_SYNC_TABLES, ...rows });
          const place = placing(tx, trackIds, rows.playlistEntries);
          applyRows(tx, rows, place, changed, now, splitterOf(tx));
          markUnseen(tx, place);
          return changed;
        }),
      );
    }
    const last: typeof syncPending.$inferSelect | undefined = ready[ready.length - 1];
    if (last === undefined || ready.length < PENDING_READ_AT_ONCE) break;
    after = { kind: last.kind, id: last.id };
    yield;
  }
  // A snapshot-only Library play is already visible; attach it once its
  // account song or file arrives, keeping its play id and display snapshot. Read by play
  // id, so each step touches only the plays it read: a play's key has no index of its own.
  const detachedPlay = and(isNull(playEvents.trackId), isNull(playEvents.videoId));
  for (let after = 0; ;) {
    yield;
    const plays: { id: number; key: string }[] = db
      .select({ id: playEvents.id, key: sql<string>`${playEvents.recordingKey}` })
      .from(playEvents)
      .where(and(detachedPlay, isNotNull(playEvents.recordingKey), gt(playEvents.id, after)))
      .orderBy(asc(playEvents.id))
      .limit(PENDING_READ_AT_ONCE)
      .all();
    yield;
    const trackIds =
      plays.length === 0
        ? new Map<string, number>()
        : selectAccountTrackIds(db, [...new Set(plays.map((play) => play.key))]);
    const placed = plays.flatMap(({ id, key }) => {
      const trackId = trackIds.get(key);
      return trackId === undefined ? [] : [{ id, trackId }];
    });
    for (let start = 0; start < placed.length; start += ATTACHED_AT_ONCE) {
      yield;
      db.transaction((tx) => {
        for (const { id, trackId } of placed.slice(start, start + ATTACHED_AT_ONCE)) {
          tx.update(playEvents)
            .set({ trackId })
            .where(and(eq(playEvents.id, id), detachedPlay))
            .run();
        }
      });
      applied({ ...nothingChanged(), plays: true });
    }
    const last: { id: number } | undefined = plays[plays.length - 1];
    if (last === undefined || plays.length < PENDING_READ_AT_ONCE) return;
    after = last.id;
  }
}

/** What a page of a member's pull of one collaborative playlist did here. */
export interface PlaylistPageResult {
  /** The playlist or its entries changed. */
  readonly changed: boolean;
  /** The page holds the owner's deletion of the playlist: nothing was applied. */
  readonly deleted: boolean;
}

/**
 * Applies a page of a member's pull of the collaborative playlist [playlistSyncId]: its row
 * and entries merged as an account page's are, a Library entry matched to this device's
 * Tracks by its fields (`placeLibraryEntry`), and the page's cursor kept as the playlist's
 * own, in the same transaction. Once the playlist is here, the entries an earlier page left
 * waiting for its row (`sync_pending`) are placed with the page's. It reads only the Tracks
 * those entries name or could match. A page that deletes the playlist applies nothing: the
 * caller keeps it as the member's private copy.
 */
export const applyPlaylistPage = (
  db: LibraryDatabase,
  playlistSyncId: string,
  page: SyncPullPage,
  now: number,
): PlaylistPageResult =>
  db.transaction((tx) => {
    const { playlists, syncPending } = schema;
    const own = page.playlists.filter((row) => row.id === playlistSyncId);
    if (own.some((row) => row.deleted)) return { changed: false, deleted: true };
    const pulled = page.playlistEntries.filter(
      (row) => !("playlistId" in row) || row.playlistId === playlistSyncId,
    );
    const changed = nothingChanged();
    // Entries an earlier page left waiting for the playlist's row (`sync_pending`).
    const waiting = tx
      .select({ id: syncPending.id, row: syncPending.row })
      .from(syncPending)
      .where(
        and(eq(syncPending.kind, "playlistEntries"), eq(syncPending.playlistKey, playlistSyncId)),
      )
      .all()
      .map((row) => JSON.parse(row.row) as SyncPlaylistEntry);
    const named = [...waiting, ...pulled];
    // Placed before the playlist's row, so a playlist new here isn't marked changed elsewhere.
    const place = placing(
      tx,
      selectAccountTrackIds(
        tx,
        libraryEntries(named).map((entry) => entry.songId),
      ),
      named,
    );
    for (const row of own) {
      if (applyPlaylist(tx, row, now, place)) changed.playlists = true;
    }
    const here =
      tx
        .select({ id: playlists.id })
        .from(playlists)
        .where(eq(playlists.syncId, playlistSyncId))
        .get() !== undefined;
    const ready = here ? waiting : [];
    for (const row of ready) unpend(tx, "playlistEntries", row.id);
    const entries = [...ready, ...pulled];
    applyRows(
      tx,
      { playlistEntries: entries, favorites: [], plays: [], dislikes: [] },
      place,
      changed,
      now,
      splitterOf(tx),
    );
    markUnseen(tx, place);
    tx.update(schema.collaborations)
      .set({ cursor: page.cursor })
      .where(eq(schema.collaborations.playlistSyncId, playlistSyncId))
      .run();
    return { changed: changed.playlists, deleted: false };
  });
