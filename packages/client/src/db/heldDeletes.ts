/**
 * Playlist deletes held while their toast offers Undo (`playlistDeletion.ts`): the playlist is
 * marked deleted here, so nothing lists it, but keeps its entries and its last change's stamp,
 * and nothing of it is sent. The pull and the push read these through this file.
 */
import { eq, sql, type SQL } from "drizzle-orm";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";

import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";

/** Whether the playlist [id] (a column) has no held delete. */
export const notHeld = (id: AnySQLiteColumn): SQL =>
  sql`${id} NOT IN (SELECT ${schema.heldPlaylistDeletes.playlistId} FROM ${schema.heldPlaylistDeletes})`;

/** Whether the playlist [id]'s delete is held. */
export const isHeld = (db: LibraryDatabase, id: number): boolean =>
  db
    .select()
    .from(schema.heldPlaylistDeletes)
    .where(eq(schema.heldPlaylistDeletes.playlistId, id))
    .get() !== undefined;

/** Ends the hold on the playlist [id]'s delete; false when it had none. */
export const releaseHeld = (db: LibraryDatabase, id: number): boolean =>
  db
    .delete(schema.heldPlaylistDeletes)
    .where(eq(schema.heldPlaylistDeletes.playlistId, id))
    .returning()
    .all().length > 0;
