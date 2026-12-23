import type { QueueWrite, SavedQueueParts } from "@wave/core";
import { eq, sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { queueSongs, savedPlayback } from "./schema.ts";

const ID = 1;

/** The saved queue's parts (see Core's `savedQueueState`) and where its current entry was. */
export interface SavedPlayback {
  readonly parts: SavedQueueParts;
  readonly positionMs: number;
}

export const loadPlayback = (db: LibraryDatabase): SavedPlayback | null => {
  const row = db
    .select({
      queue: savedPlayback.queue,
      metadata: savedPlayback.metadata,
      index: savedPlayback.queueIndex,
      positionMs: savedPlayback.positionMs,
    })
    .from(savedPlayback)
    .where(eq(savedPlayback.id, ID))
    .get();
  if (row === undefined) return null;
  const { positionMs, ...parts } = row;
  return { parts, positionMs };
};

/** One queued song's saved details (`queue_songs`), as the app wrote them. */
export interface QueueSongRow {
  readonly trackId: string;
  readonly details: string;
}

/** What a save changes of the queue's songs' details (Core's `queueSongsWrite`). */
export interface QueueSongRows {
  readonly changed: readonly QueueSongRow[];
  readonly gone: readonly string[];
}

export const loadQueueSongs = (db: LibraryDatabase): QueueSongRow[] =>
  db.select().from(queueSongs).all();

const saveQueueSongs = (db: LibraryDatabase, { changed, gone }: QueueSongRows): void => {
  if (changed.length > 0)
    db.run(sql`INSERT INTO queue_songs (track_id, details)
      SELECT json_extract(value, '$.trackId'), json_extract(value, '$.details')
      FROM json_each(${JSON.stringify(changed)}) WHERE true
      ON CONFLICT (track_id) DO UPDATE SET details = excluded.details`);
  if (gone.length > 0)
    db.run(sql`DELETE FROM queue_songs
      WHERE track_id IN (SELECT value FROM json_each(${JSON.stringify(gone)}))`);
};

/**
 * Writes only the parts [write] has (Core's `queueWrite`): a skip updates the
 * index and position, leaving the queue's JSON alone. The first queue makes the row.
 * The details of its [songs] go in the same transaction, so a queue is never saved without them.
 */
export const savePlayback = (
  db: LibraryDatabase,
  write: QueueWrite,
  now: number,
  songs?: QueueSongRows,
): void => {
  if (songs === undefined || songs.changed.length + songs.gone.length === 0) {
    saveParts(db, write, now);
    return;
  }
  db.transaction((tx) => {
    saveQueueSongs(tx, songs);
    saveParts(tx, write, now);
  });
};

const saveParts = (db: LibraryDatabase, write: QueueWrite, now: number): void => {
  const row = {
    ...(write.metadata === undefined ? {} : { metadata: write.metadata }),
    ...(write.index === undefined ? {} : { queueIndex: write.index }),
    ...(write.positionMs === undefined ? {} : { positionMs: Math.round(write.positionMs) }),
  };
  if (write.queue !== undefined) {
    const set = { ...row, queue: write.queue, updatedAt: now };
    db.insert(savedPlayback)
      .values({ id: ID, ...set })
      .onConflictDoUpdate({ target: savedPlayback.id, set })
      .run();
  } else if (Object.keys(row).length > 0) {
    db.update(savedPlayback)
      .set({ ...row, updatedAt: now })
      .where(eq(savedPlayback.id, ID))
      .run();
  }
};
