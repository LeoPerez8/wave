/**
 * Recognized songs (docs/spec.md, "Recognize"): Recognize's matches, kept on this phone only.
 * Nothing here is synced or leaves the phone, and signing out keeps it.
 */
import { recognizedSongsDropped } from "@wave/core";
import { desc, eq, inArray } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import { artwork, recognizedSongs, tracks } from "./schema.ts";

/** A kept match: Core's `writeRecognizeMatch` text and when it arrived. */
export interface RecognizedSongRow {
  readonly id: number;
  /** When the match arrived, in milliseconds since the epoch. */
  readonly at: number;
  readonly match: string;
  /** The Library song's cover files it resolved to, while that song is still there. */
  readonly files: { readonly thumbPath: string; readonly artworkPath: string } | null;
}

/** Rows per insert, each of four values: well under SQLite's limit on bound values. */
const ROWS_PER_INSERT = 200;

/** A match taken off the list, as it was stored: what Undo puts back (`restoreRecognizedSongs`). */
export type RemovedRecognizedSong = typeof recognizedSongs.$inferSelect;

/** The kept matches, newest first. */
export const listRecognizedSongs = (db: LibraryDatabase): readonly RecognizedSongRow[] =>
  db
    .select({
      id: recognizedSongs.id,
      at: recognizedSongs.recognizedAt,
      match: recognizedSongs.match,
      thumbPath: artwork.thumbPath,
      artworkPath: artwork.path,
    })
    .from(recognizedSongs)
    .leftJoin(tracks, eq(tracks.id, recognizedSongs.trackId))
    .leftJoin(artwork, eq(artwork.hash, tracks.artworkHash))
    .orderBy(desc(recognizedSongs.recognizedAt), desc(recognizedSongs.id))
    .all()
    .map(({ thumbPath, artworkPath, ...row }) => ({
      ...row,
      files: thumbPath === null || artworkPath === null ? null : { thumbPath, artworkPath },
    }));

/**
 * Keeps a match that arrived [at], resolved to Library song [trackId] if it did, and drops
 * what Core's `recognizedSongsDropped` says no longer fits.
 */
export const keepRecognizedSong = (
  db: LibraryDatabase,
  match: string,
  at: number,
  trackId: number | null,
): void =>
  db.transaction((tx) => {
    tx.insert(recognizedSongs).values({ recognizedAt: at, match, trackId }).run();
    dropOldest(tx);
  });

/** Drops what Core's `recognizedSongsDropped` says no longer fits. */
const dropOldest = (tx: LibraryDatabase): void => {
  const kept = tx
    .select({ id: recognizedSongs.id, at: recognizedSongs.recognizedAt })
    .from(recognizedSongs)
    .all();
  const dropped = recognizedSongsDropped(kept);
  if (dropped.length > 0)
    tx.delete(recognizedSongs)
      .where(inArray(recognizedSongs.id, [...dropped]))
      .run();
};

/** Takes match [id] off the list, and gives it for Undo; none when it was gone already. */
export const removeRecognizedSong = (db: LibraryDatabase, id: number): RemovedRecognizedSong[] =>
  db.delete(recognizedSongs).where(eq(recognizedSongs.id, id)).returning().all();

/** Takes every match off the list, and gives them for Undo. */
export const clearRecognizedSongs = (db: LibraryDatabase): RemovedRecognizedSong[] =>
  db.delete(recognizedSongs).returning().all();

/** Undo: puts [removed] back as they were, among any match that arrived since. */
export const restoreRecognizedSongs = (
  db: LibraryDatabase,
  removed: readonly RemovedRecognizedSong[],
): void =>
  db.transaction((tx) => {
    for (const rows of chunks(removed, ROWS_PER_INSERT))
      tx.insert(recognizedSongs)
        .values([...rows])
        .onConflictDoNothing()
        .run();
    dropOldest(tx);
  });
