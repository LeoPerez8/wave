/**
 * What Made for you's rules read from the Library database (Core's
 * `madeForYouPlaylists`), in one pass: each song's latest counted play, the
 * favorites' star dates, the oldest counted play and the counted plays inside
 * each Throwbacks week.
 */
import { throwbackWindows, type ThrowbackPlay } from "@wave/core";
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";

/** Made for you's reads (`readMadeForYou`). */
export interface MadeForYouReads {
  readonly lastCountedAt: ReadonlyMap<number, number>;
  readonly favorites: ReadonlyMap<number, number>;
  readonly oldestPlayAt: number | null;
  readonly throwbackPlays: ReadonlyMap<string, readonly ThrowbackPlay[]>;
}

/** Reads Made for you's inputs at [now], the plays of each Throwbacks week by its id. */
export const readMadeForYou = (db: LibraryDatabase, now: number): MadeForYouReads => {
  const totals = db.all<{ id: number; at: number }>(
    sql`SELECT track_id AS id, last_counted_at AS at FROM play_totals
      WHERE counted_plays > 0 AND last_counted_at IS NOT NULL`,
  );
  const favorites = db.all<{ id: number; at: number }>(
    sql`SELECT track_id AS id, added_at AS at FROM favorites WHERE deleted = 0`,
  );
  const oldest = db.all<{ at: number | null }>(
    sql`SELECT min(started_at) AS at FROM play_events WHERE counted = 1`,
  )[0]?.at;
  const throwbackPlays = new Map<string, readonly ThrowbackPlay[]>();
  for (const week of throwbackWindows(now, oldest ?? null)) {
    const plays = db.all<{ id: number; at: number; imported: number }>(
      sql`SELECT track_id AS id, started_at AS at, imported_from IS NOT NULL AS imported
        FROM play_events
        WHERE counted = 1 AND track_id IS NOT NULL
        AND started_at >= ${week.start} AND started_at < ${week.end}`,
    );
    throwbackPlays.set(
      week.id,
      plays.map((play) => ({ id: play.id, at: play.at, imported: play.imported === 1 })),
    );
  }
  return {
    lastCountedAt: new Map(totals.map((row) => [row.id, row.at])),
    favorites: new Map(favorites.map((row) => [row.id, row.at])),
    oldestPlayAt: oldest ?? null,
    throwbackPlays,
  };
};
