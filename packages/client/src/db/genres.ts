/**
 * The songs of a genre (its screen and its long-press menu). Kept free of
 * Expo so the store tests run it against a real SQLite (`testDatabase.ts`).
 */
import { inArray, type SQL } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";
import { BY_TITLE, trackIdQuery, trackQuery } from "./tracks.ts";

/**
 * The songs listed under any of the genres (`genre_order`), each once: their own and those with one
 * of them beside theirs.
 */
const listedUnder = (db: LibraryDatabase, genreIds: readonly number[]): SQL =>
  inArray(
    schema.tracks.id,
    db
      .select({ id: schema.genreOrder.id })
      .from(schema.genreOrder)
      .where(inArray(schema.genreOrder.genreId, [...genreIds])),
  );

/** A genre's songs, or a genre family's (all of its genres'), each once, by title. */
export const selectGenreSongs = (db: LibraryDatabase, ...genreIds: readonly number[]) =>
  trackQuery(db)
    .where(listedUnder(db, genreIds))
    .orderBy(...BY_TITLE)
    .all();

/** `selectGenreSongs`' songs, their ids alone and in no order: Add to Playlist's marks (#2415). */
export const selectGenreSongIds = (db: LibraryDatabase, ...genreIds: readonly number[]): number[] =>
  trackIdQuery(db)
    .where(listedUnder(db, genreIds))
    .all()
    .map((row) => row.id);
