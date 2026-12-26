import {
  STATS_SONG_MIN_PLAYS,
  statsSongLists,
  statsWindow,
  type SongPlayTotals,
  type StatsSongList,
  type StatsSongPlays,
  type StatsSongReason,
  type StatsWindow,
} from "@wave/core";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

import type { LibraryDatabase } from "./database.ts";
import { decodedValues } from "./offThreadReads.ts";
import { songRows, type StatsReads, type StatsSong } from "./statsQueries.ts";

/** A song on a list of Stats' Songs page, its row loaded. */
export interface StatsSongEntry {
  readonly item: StatsSong;
  readonly reason: StatsSongReason;
}

export type StatsSongsPage = readonly StatsSongList<StatsSongEntry>[];

const songPlaysRow = (row: readonly unknown[]): StatsSongPlays => ({
  songId: row[0] as number,
  ended: row[1] as number,
  skipped: row[2] as number,
  finished: row[3] as number,
  countedAt: JSON.parse(row[4] as string) as number[],
});

/** A play that ended by itself or by the listener: neither one still going on, whatever is on record
 * for it, nor an interrupted one. */
const ENDED = sql`NOT ongoing AND end_reason <> 'interrupted'`;

/** How many of a group's plays ended, and how many of those were skipped (Core's `EndedPlays`). */
export const endedPlaysSql = sql`count(*) FILTER (WHERE ${ENDED}) AS "ended",
  count(*) FILTER (WHERE ${ENDED} AND end_reason = 'skipped') AS "skipped"`;

/**
 * Each song's plays within [window] as Core's `statsSongLists` reads them, in no order: Wave's
 * own, removed ones left out. A song with too few plays for any list is left out.
 */
export const statsSongPlays = (db: LibraryDatabase, window: StatsWindow): StatsSongPlays[] =>
  decodedValues(
    db,
    sql`SELECT song_id,
        ${endedPlaysSql},
        count(*) FILTER (WHERE ${ENDED} AND end_reason = 'completed'),
        json_group_array(started_at) FILTER (WHERE counted)
      FROM play_events
      WHERE started_at BETWEEN ${window.from ?? 0} AND ${window.to}
        AND imported_from IS NULL AND NOT removed AND song_id IS NOT NULL
      GROUP BY song_id HAVING count(*) >= ${STATS_SONG_MIN_PLAYS}`,
    songPlaysRow,
  );

interface StatsSongsReads<E> extends Pick<StatsReads<E>, "songsByIds" | "streamedSongsByIds"> {
  readonly statsSongPlays: (window: StatsWindow) => Effect.Effect<readonly StatsSongPlays[], E>;
  readonly shownSongs: (
    ids: readonly number[],
  ) => Effect.Effect<ReadonlyMap<number, SongPlayTotals["song"]>, E>;
}

/** Stats' Songs page over the last 12 months. */
export const statsSongsPage = <E>(
  store: StatsSongsReads<E>,
  now = Date.now,
): Effect.Effect<StatsSongsPage, E> =>
  Effect.gen(function* () {
    const at = now();
    const lists = statsSongLists(yield* store.statsSongPlays(statsWindow("year", at)), at);
    const ids = [...new Set(lists.flatMap(({ songs }) => songs.map(({ songId }) => songId)))];
    if (ids.length === 0) return [];
    const shown = yield* store.shownSongs(ids);
    const rowOf = yield* songRows(store, [...shown.values()]);
    return lists.flatMap(({ kind, songs }) => {
      const entries = songs.flatMap(({ songId, reason }): StatsSongEntry[] => {
        const song = shown.get(songId);
        const item = song === undefined ? undefined : rowOf(song);
        return item === undefined ? [] : [{ item, reason }];
      });
      return entries.length === 0 ? [] : [{ kind, songs: entries }];
    });
  });
