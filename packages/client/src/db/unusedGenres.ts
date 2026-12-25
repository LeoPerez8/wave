import { sql, type SQL } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";

/**
 * Deletes the genres nothing names any more, only those [which] picks if given: no song is filed
 * under one, and no decision holds it beside a song's own. A stale decision keeps its genre too,
 * since its song is listed again once it has the genres it was decided with.
 */
export const dropUnusedGenres = (db: LibraryDatabase, which: SQL = sql`true`): void => {
  db.run(sql`DELETE FROM genres WHERE ${which}
    AND NOT EXISTS (SELECT 1 FROM tracks WHERE tracks.genre_id = genres.id)
    AND NOT EXISTS (SELECT 1 FROM track_genre_decisions d WHERE d.genre_key = genres.key)`);
};
