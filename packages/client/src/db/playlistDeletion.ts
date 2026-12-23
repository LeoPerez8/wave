/**
 * Deleting playlists with Undo (docs/spec.md, "Undo of a deleted playlist"). The account's own
 * playlist is deleted at once, as tombstones that sync, and Undo brings those back as a newer
 * change. A collaborative playlist's delete would leave every member a private copy that no Undo
 * could take back, so it is held: hidden here, and sent only once confirmed. The hold is a row
 * of the store, so closing Wave keeps it and the next start confirms it. Kept free of Expo so
 * the store tests run it against a real SQLite (`testDatabase.ts`).
 */
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { releaseHeld } from "./heldDeletes.ts";
import { deletePlaylist, linkPlaylistEntries } from "./playlists.ts";
import * as schema from "./schema.ts";
import { stamped } from "./sync.ts";

/** What one delete did, kept only for its toast's lifetime. */
export interface PlaylistsDeletion {
  /** The account's own playlists, each with the entries that went with it. */
  readonly deleted: readonly { readonly playlistId: number; readonly itemIds: readonly number[] }[];
  /** The collaborative ones, whose delete is held. */
  readonly held: readonly number[];
}

/** Deletes the playlists [ids] together, holding the collaborative ones' deletes. */
export const deletePlaylists = (
  db: LibraryDatabase,
  ids: readonly number[],
  now: number,
): PlaylistsDeletion =>
  db.transaction((tx) => {
    const { collaborations, heldPlaylistDeletes, playlists } = schema;
    const live = tx
      .select({ id: playlists.id, collaborative: collaborations.playlistSyncId })
      .from(playlists)
      .leftJoin(collaborations, eq(collaborations.playlistSyncId, playlists.syncId))
      .where(and(inArray(playlists.id, [...ids]), eq(playlists.deleted, false)))
      .all();
    const deleted: { playlistId: number; itemIds: number[] }[] = [];
    const held: number[] = [];
    for (const { id, collaborative } of live) {
      if (collaborative === null) {
        deleted.push({ playlistId: id, itemIds: deletePlaylist(tx, id, now) });
        continue;
      }
      // No stamp: it isn't a change yet, so a pull still applies to it and Undo sends nothing.
      tx.update(playlists).set({ deleted: true }).where(eq(playlists.id, id)).run();
      tx.insert(heldPlaylistDeletes).values({ playlistId: id }).run();
      held.push(id);
    }
    return { deleted, held };
  });

/**
 * Undo of [deletion]: its playlists come back with their songs, order, dates, image and
 * Graveyard. A held one was never deleted, so it only shows again; the others are stamped as
 * restored now, which wins over the delete on every device. Entries removed before the delete
 * stay removed, and so does one another device removed since.
 */
export const undoPlaylistsDeletion = (
  db: LibraryDatabase,
  deletion: PlaylistsDeletion,
  now: number,
): void =>
  db.transaction((tx) => {
    const { playlists, playlistItems } = schema;
    for (const id of deletion.held) {
      // Confirmed meanwhile, or deleted on another device: the hold is gone, and it stays deleted.
      if (!releaseHeld(tx, id)) continue;
      tx.update(playlists).set({ deleted: false }).where(eq(playlists.id, id)).run();
    }
    for (const { playlistId, itemIds } of deletion.deleted) {
      tx.update(playlists)
        .set({ deleted: false, updatedAt: now, ...stamped(playlists, now) })
        .where(and(eq(playlists.id, playlistId), eq(playlists.deleted, true)))
        .run();
      const stampedNow = stamped(playlistItems, now);
      tx.update(playlistItems)
        // The restore's time is the change's own: what lets it win over the removal (Core's merge).
        .set({ deleted: false, ...stampedNow, restoredAt: stampedNow.changedAt })
        .where(
          and(
            eq(playlistItems.playlistId, playlistId),
            eq(playlistItems.deleted, true),
            isNull(playlistItems.removedAt),
            sql`${playlistItems.id} IN (SELECT value FROM json_each(${JSON.stringify(itemIds)}))`,
          ),
        )
        .run();
    }
    // A streamed entry may have downloaded while the toast was showing.
    if (deletion.deleted.length > 0) linkPlaylistEntries(tx, now);
  });

/**
 * Confirms every held delete but those of [undoable] (their toast still offers Undo): each
 * becomes a delete as any other, which the next sync sends. Returns the playlists confirmed.
 */
export const confirmHeldDeletes = (
  db: LibraryDatabase,
  undoable: ReadonlySet<number>,
  now: number,
): number[] =>
  db.transaction((tx) => {
    const { heldPlaylistDeletes, playlists } = schema;
    const ids = tx
      .select({ id: heldPlaylistDeletes.playlistId })
      .from(heldPlaylistDeletes)
      .all()
      .flatMap(({ id }) => (undoable.has(id) ? [] : [id]));
    for (const id of ids) {
      releaseHeld(tx, id);
      tx.update(playlists).set({ deleted: false }).where(eq(playlists.id, id)).run();
      deletePlaylist(tx, id, now);
    }
    return ids;
  });
