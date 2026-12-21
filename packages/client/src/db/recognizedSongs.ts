/**
 * Recognized songs (docs/spec.md, "Recognize"): Recognize's matches, kept on this phone only.
 * Nothing here is synced or leaves the phone, and signing out keeps it.
 */
import { recognizedSongsDropped } from "@wave/core";
import { desc, eq, inArray } from "drizzle-orm";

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
    const kept = tx
      .select({ id: recognizedSongs.id, at: recognizedSongs.recognizedAt })
      .from(recognizedSongs)
      .all();
    const dropped = recognizedSongsDropped(kept);
    if (dropped.length > 0)
      tx.delete(recognizedSongs)
        .where(inArray(recognizedSongs.id, [...dropped]))
        .run();
  });

/** Takes match [id] off the list. */
export const removeRecognizedSong = (db: LibraryDatabase, id: number): void => {
  db.delete(recognizedSongs).where(eq(recognizedSongs.id, id)).run();
};

/** Takes every match off the list. */
export const clearRecognizedSongs = (db: LibraryDatabase): void => {
  db.delete(recognizedSongs).run();
};
