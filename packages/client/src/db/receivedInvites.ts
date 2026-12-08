/**
 * The invites to collaborative playlists the account signed in received and hasn't answered
 * (docs/spec.md, "Collaborative playlists", Invites), as its last sync cycle pulled them: each
 * with a preview of its playlist, shown read-only until Accept or Decline. The pull replaces
 * them wholesale; answering one forgets it at once; signing out empties them.
 */
import {
  collaborativeEntryMatcher,
  playlistMosaic,
  readPlaylistEntrySong,
  receivedInvitesCall,
  writePlaylistEntrySong,
  type CollaborationMember,
  type PlaylistInvite,
  type ReceivedInvite,
  type StoredPlaylistSong,
  type SyncPlaylistEntry,
} from "@wave/core";
import { desc, eq, sql } from "drizzle-orm";

import type { PlaylistEntryRow, SongRow } from "../types.ts";
import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";
import { entryCandidates } from "./syncRows.ts";
import { songRows } from "./tracks.ts";

/** A received invite with what its preview shows of the playlist. */
export interface InvitePreview extends ReceivedInvite {
  /** The playlist's mosaic: its entries' first distinct covers. */
  readonly artworkPaths: readonly string[];
  /** The length of the entries the preview lists. */
  readonly durationMs: number;
  /** The playlist's members as the service lists them, the sender among them. */
  readonly members: readonly CollaborationMember[];
  /**
   * The playlist's entries in order, each as this device would play it: one of its Library
   * songs, else streamed or searched for (Core's `collaborativeEntryMatcher`), with who added it.
   * An entry with nothing to show is left out.
   */
  readonly entries: readonly PlaylistEntryRow[];
}

const READ_INVITES = receivedInvitesCall();

/** The invite kept as [stored] (JSON of a `PlaylistInvite`), or null when it can't be read. */
const readInvite = (stored: string): PlaylistInvite | null =>
  READ_INVITES.read(`{"invites":[${stored}]}`)?.value[0] ?? null;

/**
 * Keeps [invites] as the account's invites, in place of the ones held; true when that changed
 * what the device holds.
 */
export const keepReceivedInvites = (
  db: LibraryDatabase,
  invites: readonly PlaylistInvite[],
): boolean => {
  const { receivedInvites } = schema;
  const rows = invites.map((invite) => ({
    playlistSyncId: invite.playlistId,
    invite: JSON.stringify(invite),
    createdAt: invite.createdAt,
  }));
  return db.transaction((tx) => {
    const held = new Map(
      tx
        .select()
        .from(receivedInvites)
        .all()
        .map((row) => [row.playlistSyncId, row.invite]),
    );
    const same =
      held.size === rows.length && rows.every((row) => held.get(row.playlistSyncId) === row.invite);
    if (same) return false;
    tx.delete(receivedInvites).run();
    if (rows.length > 0) tx.insert(receivedInvites).values(rows).onConflictDoNothing().run();
    return true;
  });
};

/** Forgets the invite to the playlist [playlistSyncId] (answered); true when one was held. */
export const forgetReceivedInvite = (db: LibraryDatabase, playlistSyncId: string): boolean =>
  db
    .delete(schema.receivedInvites)
    .where(eq(schema.receivedInvites.playlistSyncId, playlistSyncId))
    .returning({ id: schema.receivedInvites.playlistSyncId })
    .all().length > 0;

/** Whether any invite waits for an answer. */
export const hasReceivedInvites = (db: LibraryDatabase): boolean =>
  db.select({ id: schema.receivedInvites.playlistSyncId }).from(schema.receivedInvites).get() !==
  undefined;

type LiveEntry = Extract<SyncPlaylistEntry, { readonly playlistId: string }>;

/** What a live [entry] shows here: a Library song's id, a stored song, or nothing. */
type Shown = { readonly trackId: number } | { readonly stored: StoredPlaylistSong } | null;

/** The account's invites, newest first, each with its playlist's preview. */
export const selectReceivedInvites = (db: LibraryDatabase): InvitePreview[] => {
  const { receivedInvites } = schema;
  const invites = db
    .select({ invite: receivedInvites.invite })
    .from(receivedInvites)
    .orderBy(desc(receivedInvites.createdAt), receivedInvites.playlistSyncId)
    .all()
    .flatMap((row) => readInvite(row.invite) ?? []);
  const live = invites.map((invite) =>
    invite.entries.filter((entry): entry is LiveEntry => !entry.deleted && "playlistId" in entry),
  );
  const match = collaborativeEntryMatcher(entryCandidates(db, live.flat()));
  const shown = live.map((entries) =>
    entries.map((entry): Shown => {
      if (entry.songId === null) {
        const stored = entry.ytSong === null ? null : readPlaylistEntrySong(entry.ytSong);
        return stored === null ? null : { stored };
      }
      const found = match({
        songId: entry.songId,
        title: entry.title ?? null,
        credit: entry.credit ?? null,
        album: entry.album ?? null,
        durationMs: entry.durationMs ?? null,
        videoId: entry.videoId ?? null,
      });
      if (found === null) return null;
      if (found.source === "library") return { trackId: found.track.id };
      const stored = readPlaylistEntrySong(writePlaylistEntrySong(found));
      return stored === null ? null : { stored };
    }),
  );
  const ids = [
    ...new Set(
      shown.flat().flatMap((each) => (each !== null && "trackId" in each ? [each.trackId] : [])),
    ),
  ];
  const tracks = new Map<number, SongRow>(
    ids.length === 0
      ? []
      : songRows(
          db,
          "library",
          sql`WHERE "tracks"."id" IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`,
        ).map((track) => [track.id, track]),
  );
  return invites.map((invite, index) => {
    const entries: PlaylistEntryRow[] = [];
    (live[index] ?? []).forEach((entry, at) => {
      const each = shown[index]?.[at] ?? null;
      if (each === null) return;
      const place = {
        itemId: at + 1,
        addedAt: entry.addedAt,
        ...(typeof entry.addedBy === "string" ? { addedBy: entry.addedBy } : {}),
      };
      if ("stored" in each) {
        entries.push({ ...place, ...each.stored });
        return;
      }
      const track = tracks.get(each.trackId);
      if (track !== undefined) entries.push({ ...place, source: "library", track });
    });
    const covers = entries.map((entry) =>
      entry.source === "library" ? entry.track.artworkPath : entry.song.artworkUrl,
    );
    const durationMs = entries.reduce(
      (sum, entry) =>
        sum + (entry.source === "library" ? entry.track.durationMs : (entry.song.durationMs ?? 0)),
      0,
    );
    return {
      id: invite.playlistId,
      playlistName: invite.playlistName ?? "",
      songCount: invite.songCount,
      from: invite.from,
      artworkPaths: playlistMosaic(covers),
      durationMs,
      members: invite.members,
      entries,
    };
  });
};
