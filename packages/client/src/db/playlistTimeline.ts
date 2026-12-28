/** Local storage and public read API for ordered playlist history. Sync owns the wire format later. */
import {
  playlistSongKey,
  searchTimelineAction,
  playlistTimelineKind,
  recoverTimelineSongs,
  timelineRecoveryIsCurrent,
  readPlaylistEntrySong,
  type TimelineAction,
  type TimelineKind,
  type TimelineSong,
} from "@wave/core";
import { and, asc, desc, eq, sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";
import type { PlaylistEntry } from "./playlists.ts";
import { timelineSnapshotRows } from "./playlistTimelineSnapshot.ts";

export interface StoredTimelineSong extends TimelineSong {
  readonly album?: string | null;
  readonly artworkUri?: string | null;
  readonly source: string;
  /** Portable song payload for streamed and imported entries; Library paths are never stored here. */
  readonly storedSong?: unknown;
}

const readSnapshot = (songJson: string): StoredTimelineSong[] => {
  const row = JSON.parse(songJson) as StoredTimelineSong | { id: string; entryText: string };
  if (!("entryText" in row)) return [row];
  const entry = readPlaylistEntrySong(row.entryText);
  if (entry === null) return [];
  const { title, artists, album, artworkUrl } = entry.song;
  return [
    {
      id: row.id,
      songKey: playlistSongKey(entry),
      title,
      artists,
      album,
      artworkUri: artworkUrl,
      source: entry.source,
      storedSong: entry.song,
    },
  ];
};

export const snapshotPlaylistTimeline = (
  db: LibraryDatabase,
  playlistId: number,
  entries?: readonly PlaylistEntry[],
): StoredTimelineSong[] => {
  if (entries === undefined)
    return db
      .all<{ song_json: string }>(
        sql`${sql.raw(timelineSnapshotRows)} AND p.id = ${playlistId} ORDER BY position`,
      )
      .flatMap(({ song_json }) => readSnapshot(song_json));
  const entryIds = new Map(
    db
      .select({
        id: schema.playlistItems.id,
        syncId: schema.playlistItems.syncId,
        recordingKey: schema.tracks.recordingKey,
      })
      .from(schema.playlistItems)
      .leftJoin(schema.tracks, eq(schema.playlistItems.trackId, schema.tracks.id))
      .where(eq(schema.playlistItems.playlistId, playlistId))
      .all()
      .map(({ id, syncId, recordingKey }) => [id, { syncId, recordingKey }]),
  );
  return entries.map((entry) => {
    const library = entry.source === "library";
    const title = library ? entry.track.title : entry.song.title;
    const artists = library ? [entry.track.artist] : entry.song.artists;
    return {
      id: entryIds.get(entry.itemId)?.syncId ?? String(entry.itemId),
      songKey:
        entry.source === "library"
          ? (entryIds.get(entry.itemId)?.recordingKey ??
            playlistSongKey({ source: "library", trackId: entry.track.id }))
          : playlistSongKey(entry),
      title,
      artists,
      album: library ? entry.track.album : entry.song.album,
      artworkUri: library ? null : entry.song.artworkUrl,
      source: entry.source,
      ...(library ? {} : { storedSong: entry.song }),
    };
  });
};

/** Current ordered song identities, used to validate selected recovery against the live playlist. */
export const selectCurrentPlaylistTimelineSongs = (
  db: LibraryDatabase,
  playlistId: number,
  page?: { offset: number; limit: number },
): StoredTimelineSong[] =>
  page === undefined
    ? snapshotPlaylistTimeline(db, playlistId)
    : db
        .all<{ song_json: string }>(
          sql`${sql.raw(timelineSnapshotRows)} AND p.id = ${playlistId} ORDER BY position LIMIT ${page.limit} OFFSET ${page.offset}`,
        )
        .flatMap(({ song_json }) => readSnapshot(song_json));

const sideSongs = (
  db: LibraryDatabase,
  actionId: string,
  side: "before" | "after",
  page?: { offset: number; limit: number },
): StoredTimelineSong[] =>
  db
    .select({ songJson: schema.playlistTimelineItems.songJson })
    .from(schema.playlistTimelineItems)
    .where(
      and(
        eq(schema.playlistTimelineItems.actionId, actionId),
        eq(schema.playlistTimelineItems.side, side),
      ),
    )
    .orderBy(asc(schema.playlistTimelineItems.position))
    .limit(page?.limit ?? -1)
    .offset(page?.offset ?? 0)
    .all()
    .flatMap(({ songJson }) => readSnapshot(songJson));

const writeSide = (
  db: LibraryDatabase,
  actionId: string,
  side: "before" | "after",
  songs: readonly StoredTimelineSong[],
): void => {
  const { playlistTimelineItems } = schema;
  for (let offset = 0; offset < songs.length; offset += 400) {
    db.insert(playlistTimelineItems)
      .values(
        songs.slice(offset, offset + 400).map((song, index) => ({
          actionId,
          side,
          position: offset + index,
          entrySyncId: song.id,
          songJson: JSON.stringify(song),
        })),
      )
      .run();
  }
};

/** Start history at creation or just before the first edit of a playlist received without history. */
export const ensurePlaylistTimelineBaseline = (
  db: LibraryDatabase,
  playlistId: number,
  at: number,
  before?: readonly StoredTimelineSong[],
): void => {
  const existing = db
    .select({ id: schema.playlistTimelineActions.id })
    .from(schema.playlistTimelineActions)
    .where(
      and(
        eq(schema.playlistTimelineActions.playlistId, playlistId),
        eq(schema.playlistTimelineActions.kind, "baseline"),
      ),
    )
    .limit(1)
    .get();
  if (existing !== undefined) return;
  const action = db
    .insert(schema.playlistTimelineActions)
    .values({ playlistId, sequence: 0, at, kind: "baseline", complete: true })
    .returning({ id: schema.playlistTimelineActions.id })
    .get();
  const playlistSyncId = db
    .select({ syncId: schema.playlists.syncId })
    .from(schema.playlists)
    .where(eq(schema.playlists.id, playlistId))
    .get()?.syncId;
  if (playlistSyncId !== undefined) resetPlaylistTimelineCursor(db, playlistSyncId);
  if (before !== undefined) writeSide(db, action.id, "after", before);
  else writeLiveSide(db, playlistId, action.id);
};

const insertAction = (
  db: LibraryDatabase,
  playlistId: number,
  at: number,
  kind: Exclude<TimelineKind, "baseline" | "legacy">,
  authorId: string | null,
) => {
  const { playlistTimelineActions } = schema;
  const sequence =
    (db
      .select({ sequence: playlistTimelineActions.sequence })
      .from(playlistTimelineActions)
      .where(eq(playlistTimelineActions.playlistId, playlistId))
      .orderBy(desc(playlistTimelineActions.sequence))
      .limit(1)
      .get()?.sequence ?? -1) + 1;
  return db
    .insert(playlistTimelineActions)
    .values({ playlistId, sequence, at, kind, authorId, complete: true })
    .returning({ id: playlistTimelineActions.id })
    .get();
};

const writeLiveSide = (db: LibraryDatabase, playlistId: number, actionId: string): void => {
  db.run(sql`INSERT INTO playlist_timeline_items (action_id, side, position, entry_sync_id, song_json)
    SELECT ${actionId}, 'after', position, entry_id, song_json
    FROM (${sql.raw(timelineSnapshotRows)} AND p.id = ${playlistId})`);
};

/** Appending preserves the entire old order. Copy that prefix inside SQLite. */
export const recordPlaylistAppend = (
  db: LibraryDatabase,
  playlistId: number,
  at: number,
  itemIds: readonly number[],
): void => {
  const action = insertAction(db, playlistId, at, "add", null);
  writeLiveSide(db, playlistId, action.id);
  db.run(sql`INSERT INTO playlist_timeline_items (action_id, side, position, entry_sync_id, song_json)
    SELECT action_id, 'before', position, entry_sync_id, song_json FROM playlist_timeline_items
    WHERE action_id = ${action.id} AND side = 'after' AND entry_sync_id NOT IN
      (SELECT sync_id FROM playlist_items WHERE id IN (SELECT value FROM json_each(${JSON.stringify(itemIds)})))`);
};

/** Saves one immutable before/after action for a committed manual batch. */
export const recordPlaylistTimelineAction = (
  db: LibraryDatabase,
  playlistId: number,
  at: number,
  before: readonly StoredTimelineSong[],
  requestedKind?: Exclude<TimelineKind, "baseline" | "legacy">,
  authorId: string | null = null,
): string | null => {
  const after = snapshotPlaylistTimeline(db, playlistId);
  const detected = playlistTimelineKind(before, after);
  if (detected === null) return null;
  ensurePlaylistTimelineBaseline(db, playlistId, at, before);
  const kind = requestedKind ?? detected;
  const action = insertAction(db, playlistId, at, kind, authorId);
  writeSide(db, action.id, "before", before);
  writeSide(db, action.id, "after", after);
  return action.id;
};

/** Reads complete versions and legacy removal markers; legacy markers intentionally have no versions. */
export const selectPlaylistTimeline = (
  db: LibraryDatabase,
  playlistId: number,
): TimelineAction<StoredTimelineSong>[] => {
  const { playlistTimelineActions } = schema;
  return db
    .select()
    .from(playlistTimelineActions)
    .where(eq(playlistTimelineActions.playlistId, playlistId))
    .orderBy(asc(playlistTimelineActions.at), asc(playlistTimelineActions.sequence))
    .all()
    .flatMap((row): TimelineAction<StoredTimelineSong>[] => {
      if (!row.complete || row.kind === "baseline" || row.kind === "legacy") return [];
      return [
        {
          id: row.id,
          at: row.at,
          sequence: row.sequence,
          kind: row.kind as TimelineAction["kind"],
          authorId: row.authorId,
          before: sideSongs(db, row.id, "before"),
          after: sideSongs(db, row.id, "after"),
        },
      ];
    });
};

export interface StoredTimelineRecord {
  readonly id: string;
  readonly sequence: number;
  readonly at: number;
  readonly kind: TimelineKind | "legacy";
  readonly authorId: string | null;
  readonly complete: boolean;
  readonly pushed: boolean;
  /** For incomplete legacy records this holds just the removed song, never a playlist version. */
  readonly before: readonly StoredTimelineSong[];
  readonly after: readonly StoredTimelineSong[];
}

const timelineRecord = (
  db: LibraryDatabase,
  row: typeof schema.playlistTimelineActions.$inferSelect,
): StoredTimelineRecord => ({
  id: row.id,
  sequence: row.sequence,
  at: row.at,
  kind: row.kind as TimelineKind | "legacy",
  authorId: row.authorId,
  complete: row.complete,
  pushed: row.pushed,
  before: row.complete || row.kind === "legacy" ? sideSongs(db, row.id, "before") : [],
  after: row.complete ? sideSongs(db, row.id, "after") : [],
});

export const selectPlaylistTimelineOpening = (db: LibraryDatabase, playlistId: number) =>
  selectPlaylistTimelineHeaders(db, playlistId, 0, 2)
    .reverse()
    .map((row) => timelineRecord(db, row));

/** Includes retained legacy removals, marked incomplete so no old version is implied. */
export const selectPlaylistTimelineRecords = (
  db: LibraryDatabase,
  playlistId: number,
  pendingOnly = false,
): StoredTimelineRecord[] =>
  db
    .select()
    .from(schema.playlistTimelineActions)
    .where(
      pendingOnly
        ? and(
            eq(schema.playlistTimelineActions.playlistId, playlistId),
            eq(schema.playlistTimelineActions.pushed, false),
          )
        : eq(schema.playlistTimelineActions.playlistId, playlistId),
    )
    .orderBy(asc(schema.playlistTimelineActions.at), asc(schema.playlistTimelineActions.sequence))
    .all()
    .map((row) => timelineRecord(db, row));

/** Keeps an immutable action received from the account, once its playlist is present locally. */
export const keepPulledPlaylistTimelineRecord = (
  db: LibraryDatabase,
  playlistSyncId: string,
  record: StoredTimelineRecord,
): boolean => {
  const playlist = db
    .select({ id: schema.playlists.id })
    .from(schema.playlists)
    .where(eq(schema.playlists.syncId, playlistSyncId))
    .get();
  if (playlist === undefined) return false;
  const found = db
    .select({ id: schema.playlistTimelineActions.id })
    .from(schema.playlistTimelineActions)
    .where(eq(schema.playlistTimelineActions.id, record.id))
    .get();
  if (found !== undefined) return false;
  const sequence =
    (db
      .select({ sequence: schema.playlistTimelineActions.sequence })
      .from(schema.playlistTimelineActions)
      .where(eq(schema.playlistTimelineActions.playlistId, playlist.id))
      .orderBy(desc(schema.playlistTimelineActions.sequence))
      .limit(1)
      .get()?.sequence ?? -1) + 1;
  db.insert(schema.playlistTimelineActions)
    .values({
      id: record.id,
      playlistId: playlist.id,
      sequence: Number.isSafeInteger(record.sequence) ? record.sequence : sequence,
      at: record.at,
      kind: record.kind,
      authorId: timelineAuthor(record.id, record.authorId),
      complete: record.complete,
      pushed: true,
    })
    .run();
  if (record.kind === "legacy") {
    writeSide(db, record.id, "before", record.before.slice(0, 1));
  } else if (record.complete) {
    writeSide(db, record.id, "before", record.before);
    writeSide(db, record.id, "after", record.after);
  }
  return true;
};

/** Marks an action after the service accepted it; retries remain safe by action id. */
export const markPlaylistTimelineActionPushed = (
  db: LibraryDatabase,
  actionId: string,
  authorId?: string | null,
  sequence?: number,
): void => {
  db.update(schema.playlistTimelineActions)
    .set({
      pushed: true,
      ...(authorId === undefined ? {} : { authorId: timelineAuthor(actionId, authorId) }),
      ...(sequence === undefined ? {} : { sequence }),
    })
    .where(eq(schema.playlistTimelineActions.id, actionId))
    .run();
};

export interface StoredTimelineVersion {
  readonly actionId: string;
  readonly side: "before" | "after";
  readonly at: number;
  readonly kind: TimelineKind;
  readonly authorId: string | null;
  readonly songs: readonly StoredTimelineSong[];
}

/** Newest first, with a stable tie breaker even for actions from different devices. */
export const selectPlaylistTimelineHeaders = (
  db: LibraryDatabase,
  playlistId: number,
  offset: number,
  limit: number,
) => {
  const a = schema.playlistTimelineActions;
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 200
  )
    throw new RangeError("Invalid timeline page");
  return db
    .select()
    .from(a)
    .where(
      and(
        eq(a.playlistId, playlistId),
        sql`${a.kind} <> 'baseline' AND (${a.complete}=1 OR ${a.kind}='legacy')`,
      ),
    )
    .orderBy(desc(a.at), desc(a.sequence), desc(a.id))
    .limit(limit)
    .offset(offset)
    .all();
};

// Compare ordered entry identities in Core. Only decode payloads for changed entries.
const changedSongs = (
  db: LibraryDatabase,
  actionId: string,
  kind: TimelineAction["kind"],
  offset: number,
  limit: number,
) => {
  const items = schema.playlistTimelineItems;
  const side = (value: "before" | "after") =>
    db
      .select({ rowId: items.id, id: items.entrySyncId })
      .from(items)
      .where(and(eq(items.actionId, actionId), eq(items.side, value)))
      .orderBy(asc(items.position))
      .all()
      .map((row) => ({ ...row, title: "", artists: [] }));
  const rows = searchTimelineAction(
    { id: actionId, kind, at: 0, authorId: null, before: side("before"), after: side("after") },
    "",
  );
  const selected = rows.slice(offset, offset + limit);
  if (!selected.length) return { songs: [], moreSongs: false };
  const moreSongs = rows.length > offset + limit;
  const songs = db
    .select({ songJson: items.songJson })
    .from(items)
    .where(
      sql`${items.id} IN (SELECT value FROM json_each(${JSON.stringify(selected.map((row) => row.rowId))}))`,
    )
    .orderBy(asc(items.position))
    .all()
    .flatMap(({ songJson }) => readSnapshot(songJson));
  return { songs, moreSongs };
};

export const selectPlaylistTimelinePage = (
  db: LibraryDatabase,
  playlistId: number,
  offset: number,
  limit: number,
  batch?: { offset: number; limit: number },
) => {
  let remaining = batch?.limit ?? Number.MAX_SAFE_INTEGER;
  const page = [];
  for (const row of selectPlaylistTimelineHeaders(db, playlistId, offset, limit)) {
    const kind = row.kind as TimelineAction["kind"] | "legacy";
    const change: ReturnType<typeof changedSongs> =
      kind === "legacy"
        ? { songs: sideSongs(db, row.id, "before"), moreSongs: false }
        : changedSongs(db, row.id, kind, page.length === 0 ? (batch?.offset ?? 0) : 0, remaining);
    page.push({ ...row, kind, ...change });
    remaining -= change.songs.length;
    if (change.moreSongs || remaining === 0) break;
  }
  return page;
};

export const selectPlaylistTimelineVersion = (
  db: LibraryDatabase,
  playlistId: number,
  actionId: string,
  side: "before" | "after",
  page?: { offset: number; limit: number },
): StoredTimelineVersion | undefined => {
  const a = schema.playlistTimelineActions;
  const row = db
    .select()
    .from(a)
    .where(and(eq(a.playlistId, playlistId), eq(a.id, actionId), eq(a.complete, true)))
    .get();
  if (!row || row.kind === "legacy" || (row.kind === "baseline" && side === "before"))
    return undefined;
  return {
    actionId,
    side,
    at: row.at,
    kind: row.kind as TimelineKind,
    authorId: row.authorId,
    songs: sideSongs(db, actionId, side, page),
  };
};

export const selectPlaylistTimelineVersions = (
  db: LibraryDatabase,
  playlistId: number,
): StoredTimelineVersion[] => {
  const rows = db
    .select()
    .from(schema.playlistTimelineActions)
    .where(
      and(
        eq(schema.playlistTimelineActions.playlistId, playlistId),
        eq(schema.playlistTimelineActions.complete, true),
      ),
    )
    .orderBy(asc(schema.playlistTimelineActions.at), asc(schema.playlistTimelineActions.id))
    .all();
  return rows.flatMap((row): StoredTimelineVersion[] => {
    if (row.kind === "legacy") return [];
    const sides: readonly ("before" | "after")[] =
      row.kind === "baseline" ? ["after"] : ["before", "after"];
    const kind = row.kind as Exclude<TimelineKind, "legacy">;
    return sides.map((side) => ({
      actionId: row.id,
      side,
      at: row.at,
      kind,
      authorId: row.authorId,
      songs: sideSongs(db, row.id, side),
    }));
  });
};

/** Returns the neighbour-based selected recovery order, or null if any edit check is stale. */
export const planPlaylistTimelineRecovery = (
  current: readonly StoredTimelineSong[],
  version: StoredTimelineVersion,
  selectedEntryIds: readonly string[],
  expectedCurrentEntryIds: readonly string[],
): StoredTimelineSong[] | null => {
  if (
    !timelineRecoveryIsCurrent(
      expectedCurrentEntryIds,
      current.map((song) => song.id),
    )
  )
    return null;
  const desired = recoverTimelineSongs(current, version.songs, selectedEntryIds);
  // Reject the whole selection if any entry disappeared or its recording was re-added.
  return desired.length === current.length + selectedEntryIds.length ? desired : null;
};

/** A viewer's hidden action IDs; the account key lets sync carry the same private choice to their devices. */
export const selectHiddenPlaylistTimelineActions = (
  db: LibraryDatabase,
  playlistSyncId: string,
  accountId: string,
): string[] =>
  db
    .select({ actionId: schema.playlistTimelineHidden.actionId })
    .from(schema.playlistTimelineHidden)
    .where(
      and(
        eq(schema.playlistTimelineHidden.playlistSyncId, playlistSyncId),
        eq(schema.playlistTimelineHidden.accountId, accountId),
        eq(schema.playlistTimelineHidden.hidden, true),
      ),
    )
    .all()
    .map(({ actionId }) => actionId);

export const hidePlaylistTimelineAction = (
  db: LibraryDatabase,
  playlistSyncId: string,
  actionId: string,
  accountId: string,
  at: number,
): void => {
  const belongs = db
    .select({ syncId: schema.playlists.syncId })
    .from(schema.playlistTimelineActions)
    .innerJoin(schema.playlists, eq(schema.playlistTimelineActions.playlistId, schema.playlists.id))
    .where(
      and(
        eq(schema.playlistTimelineActions.id, actionId),
        sql`(${schema.playlistTimelineActions.complete} = 1 OR ${schema.playlistTimelineActions.kind} = 'legacy')`,
        sql`${schema.playlistTimelineActions.kind} <> 'baseline'`,
        eq(schema.playlists.syncId, playlistSyncId),
      ),
    )
    .get();
  if (belongs === undefined || accountId.length === 0)
    throw new Error("Timeline action or viewer is invalid");
  db.insert(schema.playlistTimelineHidden)
    .values({
      playlistSyncId,
      actionId,
      accountId,
      hiddenAt: at,
      hidden: true,
      changedAt: at,
      phoneId: db.get<{ phone_id: string }>("SELECT phone_id FROM phone")?.phone_id ?? "unknown",
      pushed: false,
    })
    .onConflictDoUpdate({
      target: [
        schema.playlistTimelineHidden.playlistSyncId,
        schema.playlistTimelineHidden.actionId,
        schema.playlistTimelineHidden.accountId,
      ],
      set: {
        hiddenAt: at,
        hidden: true,
        changedAt: at,
        phoneId: sql`excluded.phone_id`,
        pushed: false,
      },
      setWhere: sql`excluded.changed_at > ${schema.playlistTimelineHidden.changedAt} OR (excluded.changed_at = ${schema.playlistTimelineHidden.changedAt} AND excluded.phone_id > ${schema.playlistTimelineHidden.phoneId})`,
    })
    .run();
};

export const unhidePlaylistTimelineAction = (
  db: LibraryDatabase,
  playlistSyncId: string,
  actionId: string,
  accountId: string,
  at = Date.now(),
): void => {
  db.update(schema.playlistTimelineHidden)
    .set({
      hidden: false,
      changedAt: at,
      phoneId: db.get<{ phone_id: string }>("SELECT phone_id FROM phone")?.phone_id ?? "unknown",
      pushed: false,
    })
    .where(
      and(
        eq(schema.playlistTimelineHidden.playlistSyncId, playlistSyncId),
        eq(schema.playlistTimelineHidden.actionId, actionId),
        eq(schema.playlistTimelineHidden.accountId, accountId),
      ),
    )
    .run();
};

export interface StoredTimelineHidden {
  readonly actionId: string;
  readonly hidden: boolean;
  readonly changedAt: number;
  readonly phoneId: string;
  readonly pushed: boolean;
}

export const selectPlaylistTimelineHidden = (
  db: LibraryDatabase,
  playlistSyncId: string,
  accountId: string,
): StoredTimelineHidden[] =>
  db
    .select({
      actionId: schema.playlistTimelineHidden.actionId,
      hidden: schema.playlistTimelineHidden.hidden,
      changedAt: schema.playlistTimelineHidden.changedAt,
      phoneId: schema.playlistTimelineHidden.phoneId,
      pushed: schema.playlistTimelineHidden.pushed,
    })
    .from(schema.playlistTimelineHidden)
    .where(
      and(
        eq(schema.playlistTimelineHidden.playlistSyncId, playlistSyncId),
        eq(schema.playlistTimelineHidden.accountId, accountId),
      ),
    )
    .all();

export const keepPulledPlaylistTimelineHidden = (
  db: LibraryDatabase,
  playlistSyncId: string,
  accountId: string,
  state: Omit<StoredTimelineHidden, "pushed">,
): void => {
  const current = db
    .select({
      changedAt: schema.playlistTimelineHidden.changedAt,
      phoneId: schema.playlistTimelineHidden.phoneId,
    })
    .from(schema.playlistTimelineHidden)
    .where(
      and(
        eq(schema.playlistTimelineHidden.playlistSyncId, playlistSyncId),
        eq(schema.playlistTimelineHidden.actionId, state.actionId),
        eq(schema.playlistTimelineHidden.accountId, accountId),
      ),
    )
    .get();
  if (
    current !== undefined &&
    (current.changedAt > state.changedAt ||
      (current.changedAt === state.changedAt && current.phoneId >= state.phoneId))
  )
    return;
  db.insert(schema.playlistTimelineHidden)
    .values({
      playlistSyncId,
      actionId: state.actionId,
      accountId,
      hidden: state.hidden,
      hiddenAt: state.changedAt,
      changedAt: state.changedAt,
      phoneId: state.phoneId,
      pushed: true,
    })
    .onConflictDoUpdate({
      target: [
        schema.playlistTimelineHidden.playlistSyncId,
        schema.playlistTimelineHidden.actionId,
        schema.playlistTimelineHidden.accountId,
      ],
      set: {
        hidden: state.hidden,
        hiddenAt: state.changedAt,
        changedAt: state.changedAt,
        phoneId: state.phoneId,
        pushed: true,
      },
    })
    .run();
};

export const markPlaylistTimelineHiddenPushed = (
  db: LibraryDatabase,
  playlistSyncId: string,
  actionId: string,
  accountId: string,
  changedAt?: number,
  phoneId?: string,
): void => {
  db.update(schema.playlistTimelineHidden)
    .set({ pushed: true })
    .where(
      and(
        eq(schema.playlistTimelineHidden.playlistSyncId, playlistSyncId),
        eq(schema.playlistTimelineHidden.actionId, actionId),
        eq(schema.playlistTimelineHidden.accountId, accountId),
        ...(changedAt === undefined
          ? []
          : [eq(schema.playlistTimelineHidden.changedAt, changedAt)]),
        ...(phoneId === undefined ? [] : [eq(schema.playlistTimelineHidden.phoneId, phoneId)]),
      ),
    )
    .run();
};

export const selectPlaylistTimelineCursor = (db: LibraryDatabase, playlistSyncId: string): string =>
  db
    .select({ cursor: schema.playlistTimelineCursors.cursor })
    .from(schema.playlistTimelineCursors)
    .where(eq(schema.playlistTimelineCursors.playlistSyncId, playlistSyncId))
    .get()?.cursor ?? "0";

export const keepPlaylistTimelineCursor = (
  db: LibraryDatabase,
  playlistSyncId: string,
  cursor: string,
): void => {
  db.insert(schema.playlistTimelineCursors)
    .values({ playlistSyncId, cursor })
    .onConflictDoUpdate({ target: schema.playlistTimelineCursors.playlistSyncId, set: { cursor } })
    .run();
};

/** A new local playlist incarnation must replay history even when its sync id was reused. */
export const resetPlaylistTimelineCursor = (db: LibraryDatabase, playlistSyncId: string): void => {
  db.delete(schema.playlistTimelineCursors)
    .where(eq(schema.playlistTimelineCursors.playlistSyncId, playlistSyncId))
    .run();
};

/** Both the compact entryText snapshot and a decoded song carry the entry id at the root. */
const copyTimelineEntries = (
  tx: LibraryDatabase,
  playlistId: number,
  key: (id: string) => string,
): void => {
  const entries = tx.all<{ id: string }>(sql`
    SELECT DISTINCT entry_sync_id AS id FROM playlist_timeline_items
    WHERE action_id IN (SELECT id FROM playlist_timeline_actions WHERE playlist_id = ${playlistId})`);
  const ids = Object.fromEntries(entries.map(({ id }) => [id, key(id)]));
  tx.run(sql`
    WITH copies AS MATERIALIZED (SELECT key, value FROM json_each(${JSON.stringify(ids)}))
    UPDATE playlist_timeline_items AS item
    SET entry_sync_id = copies.value, song_json = json_set(item.song_json, '$.id', copies.value)
    FROM copies WHERE item.entry_sync_id = copies.key
      AND item.action_id IN (SELECT id FROM playlist_timeline_actions WHERE playlist_id = ${playlistId})`);
};

// The service names the uploader. A copied edit or pre-Timeline removal has no reliable author.
const timelineAuthor = (id: string, authorId: string | null) =>
  id.startsWith("private:") || id.startsWith("legacy:") ? null : authorId;

/** Move children before deleting the old action, keeping foreign keys valid throughout the copy. */
export const copyPlaylistTimeline = (
  tx: LibraryDatabase,
  playlistId: number,
  copyId: string,
  target: number,
  key: (id: string) => string,
): void => {
  const {
    playlistTimelineActions: actions,
    playlistTimelineItems: items,
    playlistTimelineHidden: hidden,
  } = schema;
  if (target === playlistId) resetPlaylistTimelineCursor(tx, copyId);
  copyTimelineEntries(tx, playlistId, key);
  const originals = tx.select().from(actions).where(eq(actions.playlistId, playlistId)).all();
  for (const action of originals) {
    const id =
      action.kind === "legacy"
        ? "legacy:" + key(action.id.slice("legacy:".length))
        : "private:" + key(action.id);
    const inserted = tx
      .insert(actions)
      .values({ ...action, playlistId: target, id, authorId: null, pushed: false })
      .onConflictDoNothing()
      .returning({ id: actions.id })
      .get();
    // Replayed actions are immutable. Their visibility can still have changed on either side.
    if (inserted) tx.update(items).set({ actionId: id }).where(eq(items.actionId, action.id)).run();
    tx.run(sql`
      INSERT INTO playlist_timeline_hidden
        (playlist_sync_id, action_id, account_id, hidden_at, hidden, changed_at, phone_id, pushed)
      SELECT ${copyId}, ${id}, account_id, hidden_at, hidden, changed_at, phone_id, 0
      FROM ${hidden} WHERE action_id = ${action.id}
      ON CONFLICT DO UPDATE SET hidden_at = excluded.hidden_at, hidden = excluded.hidden,
        changed_at = excluded.changed_at, phone_id = excluded.phone_id, pushed = 0
      WHERE excluded.changed_at > changed_at
        OR (excluded.changed_at = changed_at AND excluded.phone_id > phone_id)`);
    tx.delete(actions).where(eq(actions.id, action.id)).run();
  }
};
