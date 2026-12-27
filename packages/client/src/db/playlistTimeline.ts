/** Local storage and public read API for ordered playlist history. Sync owns the wire format later. */
import {
  playlistSongKey,
  playlistTimelineKind,
  recoverTimelineSongs,
  type TimelineAction,
  type TimelineKind,
  type TimelineSong,
} from "@wave/core";
import { and, asc, desc, eq } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";
import { selectPlaylistEntries } from "./playlists.ts";

export interface StoredTimelineSong extends TimelineSong {
  readonly album?: string | null;
  readonly artworkUri?: string | null;
  readonly source: string;
  /** Portable song payload for streamed and imported entries; Library paths are never stored here. */
  readonly storedSong?: unknown;
}

const snapshot = (db: LibraryDatabase, playlistId: number): StoredTimelineSong[] => {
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
  return selectPlaylistEntries(db, playlistId).map((entry) => {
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

const sideSongs = (
  db: LibraryDatabase,
  actionId: string,
  side: "before" | "after",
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
    .all()
    .map(({ songJson }) => JSON.parse(songJson) as StoredTimelineSong);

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

/** Current complete baseline for a newly created playlist; existing legacy state is never inferred. */
export const ensurePlaylistTimelineBaseline = (
  db: LibraryDatabase,
  playlistId: number,
  at: number,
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
  const songs = snapshot(db, playlistId);
  const action = db
    .insert(schema.playlistTimelineActions)
    .values({ playlistId, sequence: 0, at, kind: "baseline", complete: true })
    .returning({ id: schema.playlistTimelineActions.id })
    .get();
  writeSide(db, action.id, "after", songs);
};

/** Saves one immutable before/after action for a committed manual batch. */
export const recordPlaylistTimelineAction = (
  db: LibraryDatabase,
  playlistId: number,
  at: number,
  requestedKind?: Exclude<TimelineKind, "baseline" | "legacy">,
  authorId: string | null = null,
): string | null => {
  const { playlistTimelineActions } = schema;
  const latest = db
    .select({ id: playlistTimelineActions.id, kind: playlistTimelineActions.kind })
    .from(playlistTimelineActions)
    .where(
      and(
        eq(playlistTimelineActions.playlistId, playlistId),
        eq(playlistTimelineActions.complete, true),
      ),
    )
    .orderBy(desc(playlistTimelineActions.sequence))
    .limit(1)
    .get();
  if (latest === undefined) {
    ensurePlaylistTimelineBaseline(db, playlistId, at);
    return null;
  }
  const before = sideSongs(db, latest.id, "after");
  const after = snapshot(db, playlistId);
  const detected = playlistTimelineKind(before, after);
  if (detected === null) return null;
  const kind = requestedKind ?? detected;
  const sequence =
    (db
      .select({ sequence: playlistTimelineActions.sequence })
      .from(playlistTimelineActions)
      .where(eq(playlistTimelineActions.playlistId, playlistId))
      .orderBy(desc(playlistTimelineActions.sequence))
      .limit(1)
      .get()?.sequence ?? -1) + 1;
  const action = db
    .insert(playlistTimelineActions)
    .values({ playlistId, sequence, at, kind, authorId, complete: true })
    .returning({ id: playlistTimelineActions.id })
    .get();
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
  readonly at: number;
  readonly kind: TimelineKind | "legacy";
  readonly authorId: string | null;
  readonly complete: boolean;
  readonly before: readonly StoredTimelineSong[];
  readonly after: readonly StoredTimelineSong[];
}

/** Includes retained legacy removals, marked incomplete so no old version is implied. */
export const selectPlaylistTimelineRecords = (
  db: LibraryDatabase,
  playlistId: number,
): StoredTimelineRecord[] =>
  db
    .select()
    .from(schema.playlistTimelineActions)
    .where(eq(schema.playlistTimelineActions.playlistId, playlistId))
    .orderBy(asc(schema.playlistTimelineActions.at), asc(schema.playlistTimelineActions.sequence))
    .all()
    .map((row) => ({
      id: row.id,
      at: row.at,
      kind: row.kind as TimelineKind | "legacy",
      authorId: row.authorId,
      complete: row.complete,
      before: row.complete ? sideSongs(db, row.id, "before") : [],
      after: row.complete ? sideSongs(db, row.id, "after") : [],
    }));

export interface StoredTimelineVersion {
  readonly actionId: string;
  readonly side: "before" | "after";
  readonly at: number;
  readonly kind: TimelineKind;
  readonly authorId: string | null;
  readonly songs: readonly StoredTimelineSong[];
}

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
    current.length !== expectedCurrentEntryIds.length ||
    current.some((song, i) => song.id !== expectedCurrentEntryIds[i])
  )
    return null;
  if (
    selectedEntryIds.some(
      (id) =>
        !version.songs.some((song) => song.id === id) || current.some((song) => song.id === id),
    )
  )
    return null;
  return recoverTimelineSongs(current, version.songs, selectedEntryIds);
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
        eq(schema.playlistTimelineActions.complete, true),
        eq(schema.playlists.syncId, playlistSyncId),
      ),
    )
    .get();
  if (belongs === undefined || accountId.length === 0)
    throw new Error("Timeline action or viewer is invalid");
  db.insert(schema.playlistTimelineHidden)
    .values({ playlistSyncId, actionId, accountId, hiddenAt: at })
    .onConflictDoNothing()
    .run();
};

export const unhidePlaylistTimelineAction = (
  db: LibraryDatabase,
  playlistSyncId: string,
  actionId: string,
  accountId: string,
): void => {
  db.delete(schema.playlistTimelineHidden)
    .where(
      and(
        eq(schema.playlistTimelineHidden.playlistSyncId, playlistSyncId),
        eq(schema.playlistTimelineHidden.actionId, actionId),
        eq(schema.playlistTimelineHidden.accountId, accountId),
      ),
    )
    .run();
};
