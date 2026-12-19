/**
 * The songs of a genre (its screen and its long-press menu). Kept free of
 * Expo so the store tests run it against a real SQLite (`testDatabase.ts`).
 */
import { eq } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";
import { BY_TITLE, trackIdQuery, trackQuery } from "./tracks.ts";

/** A genre's songs by title, the genre screen's order. */
export const selectGenreSongs = (db: LibraryDatabase, genreId: number) =>
  trackQuery(db)
    .where(eq(schema.tracks.genreId, genreId))
    .orderBy(...BY_TITLE)
    .all();

/** `selectGenreSongs`' songs, their ids alone and in no order: Add to Playlist's marks (#2415). */
export const selectGenreSongIds = (db: LibraryDatabase, genreId: number): number[] =>
  trackIdQuery(db)
    .where(eq(schema.tracks.genreId, genreId))
    .all()
    .map((row) => row.id);
