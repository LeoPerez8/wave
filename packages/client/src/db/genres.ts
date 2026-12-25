/**
 * The songs of a genre (its screen and its long-press menu). Kept free of
 * Expo so the store tests run it against a real SQLite (`testDatabase.ts`).
 */
import { eq, inArray, type SQL } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";
import { BY_TITLE, trackIdQuery, trackQuery } from "./tracks.ts";

/** The songs listed under a genre (`genre_order`): its own and those with it beside theirs. */
const listedUnder = (db: LibraryDatabase, genreId: number): SQL =>
  inArray(
    schema.tracks.id,
    db
      .select({ id: schema.genreOrder.id })
      .from(schema.genreOrder)
      .where(eq(schema.genreOrder.genreId, genreId)),
  );

/** A genre's songs by title, the genre screen's order. */
export const selectGenreSongs = (db: LibraryDatabase, genreId: number) =>
  trackQuery(db)
    .where(listedUnder(db, genreId))
    .orderBy(...BY_TITLE)
    .all();

/** `selectGenreSongs`' songs, their ids alone and in no order: Add to Playlist's marks (#2415). */
export const selectGenreSongIds = (db: LibraryDatabase, genreId: number): number[] =>
  trackIdQuery(db)
    .where(listedUnder(db, genreId))
    .all()
    .map((row) => row.id);
