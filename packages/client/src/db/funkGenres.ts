import { funkGenre } from "@wave/core";
import { sql } from "drizzle-orm";
import type { LibraryDatabase } from "./database.ts";

/**
 * Keeps what Core says of the genres [names] and Brazilian funk, for the triggers that file songs
 * (`brazilianFunkMigration.ts`). Every writer of a genre's name calls it before writing the name; one
 * that says nothing of funk, nearly all of them, costs no write. After a change to Core's funk names,
 * a migration that calls it again corrects the Libraries that have them.
 */
export const noteFunkGenres = (db: LibraryDatabase, names: readonly string[]): void => {
  for (const name of new Set(names)) {
    const funk = funkGenre(name);
    if (funk !== null)
      db.run(sql`INSERT INTO funk_genre_names (name, brazilian, ambiguous)
        VALUES (${name}, ${Number(funk.brazilian)}, ${Number(funk.ambiguous)})
        ON CONFLICT (name) DO NOTHING`);
  }
};
