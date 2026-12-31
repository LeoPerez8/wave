/**
 * What Stats' Habits page reads (Core's `statsHabits`). Kept free of Expo so the store tests run
 * it against a real SQLite (`testDatabase.ts`).
 */
import {
  daysBefore,
  habitHourSongs,
  habitHourSpans,
  habitPlaysFrom,
  habitsFrom,
  statsHabits,
  type HabitArtist,
  type HabitPart,
  type HabitPlay,
  type HabitSong,
  type HabitsInput,
  type SongPlayTotals,
  type StatsHabits,
} from "@wave/core";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";

import type { LibraryDatabase } from "./database.ts";
import { LISTED_PLAYS } from "./listeningHistory.ts";
import { decodedValues } from "./offThreadReads.ts";
import { songFileSql } from "./songs.ts";
import { songRows, type Ranked, type StatsReads, type StatsSong } from "./statsQueries.ts";

const playRow = (row: readonly unknown[]): HabitPlay => ({
  id: row[0] as number,
  startedAt: row[1] as number,
  listenedMs: row[2] as number,
  songId: row[3] as number | null,
});

const artistRow = (row: readonly unknown[]): HabitArtist => ({
  songId: row[0] as number,
  key: row[1] as string,
  name: row[2] as string,
});

/** The days a statement looks back over; a longer run takes another. */
const RUN_DAYS = 366;

/**
 * The days in a row with music just before [from]: an index lookup a day, and none past the
 * first silent one.
 */
const runBefore = (db: LibraryDatabase, from: number): number => {
  let heard = 0;
  for (let end = from; ;) {
    const days = daysBefore(end, RUN_DAYS);
    const silent = db.all<{ at: number }>(sql`SELECT day.key AS "at"
      FROM json_each(${JSON.stringify(days)}) AS day
      WHERE NOT EXISTS (SELECT 1 FROM ${LISTED_PLAYS}
        AND started_at >= day.value ->> 'start' AND started_at < day.value ->> 'end')
      LIMIT 1`)[0];
    if (silent !== undefined) return heard + silent.at;
    heard += days.length;
    end = days.at(-1)!.start;
  }
};

/**
 * The plays of this calendar year and of the last 12 months up to [now], oldest first, and the run
 * of days the year began in: Wave's own counted plays, those Listening History lists, by its index. Each song comes with the artists of its own credit: its file's,
 * else those it keeps.
 */
export const statsHabitsInput = (db: LibraryDatabase, now: number): HabitsInput => {
  const from = habitPlaysFrom(now);
  const own = sql`FROM ${LISTED_PLAYS} AND started_at BETWEEN ${from} AND ${now}`;
  return {
    now,
    runBefore: runBefore(db, habitsFrom(now)),
    plays: decodedValues(
      db,
      sql`SELECT id, started_at, listened_ms, song_id ${own} ORDER BY started_at, id`,
      playRow,
    ),
    artists: decodedValues(
      db,
      sql`WITH heard AS (SELECT DISTINCT song_id ${own} AND song_id IS NOT NULL),
          shown AS (SELECT song_id, ${songFileSql(sql`heard.song_id`)} AS track_id FROM heard)
        SELECT shown.song_id, a.key, a.name
          FROM shown JOIN track_artists AS ta ON ta.track_id = shown.track_id
          JOIN artists AS a ON a.id = ta.artist_id
        UNION ALL
        SELECT shown.song_id, c.artist_key, coalesce(a.name, c.name)
          FROM shown JOIN song_artists AS c ON c.song_id = shown.song_id
          LEFT JOIN artists AS a ON a.key = c.artist_key
          WHERE shown.track_id IS NULL`,
      artistRow,
    ),
  };
};

/**
 * The plays of the map's square [cell] (Core's `habitHourSpans`): an index lookup for each of its
 * weekdays of the last 12 months, so the read never goes over the other hours.
 */
export const habitHourPlays = (db: LibraryDatabase, cell: number, now: number): HabitPlay[] =>
  decodedValues(
    db,
    sql`SELECT heard.id, heard.started_at, heard.listened_ms, heard.song_id
      FROM json_each(${JSON.stringify(habitHourSpans(cell, now))}) AS span
      CROSS JOIN (SELECT id, started_at, listened_ms, song_id FROM ${LISTED_PLAYS}) AS heard
      WHERE heard.started_at >= span.value ->> 'start'
        AND heard.started_at < span.value ->> 'end'`,
    playRow,
  );

/** Stats' Habits page, the songs of each part of the day with their rows. */
export interface StatsHabitsPage extends Omit<StatsHabits, "parts"> {
  readonly parts: readonly HabitPart<Ranked<StatsSong>>[];
}

interface HabitSongReads<E> extends Pick<StatsReads<E>, "librarySongs" | "streamedSongsByIds"> {
  readonly shownSongs: (
    ids: readonly number[],
  ) => Effect.Effect<ReadonlyMap<number, SongPlayTotals["song"]>, E>;
}

interface StatsHabitsReads<E> extends HabitSongReads<E> {
  readonly statsHabitsInput: (now: number) => Effect.Effect<HabitsInput, E>;
}

/** Each of [rankings]' songs with its row, in order; one that left the Library is left out. */
const rowsOf = <E>(
  store: HabitSongReads<E>,
  rankings: readonly (readonly HabitSong[])[],
): Effect.Effect<readonly (readonly Ranked<StatsSong>[])[], E> =>
  Effect.gen(function* () {
    const ids = [...new Set(rankings.flat().map(({ songId }) => songId))];
    if (ids.length === 0) return rankings.map(() => []);
    const shown = yield* store.shownSongs(ids);
    const rowOf = yield* songRows(store, [...shown.values()]);
    return rankings.map((songs) =>
      songs.flatMap(({ songId, countedPlays }): Ranked<StatsSong>[] => {
        const song = shown.get(songId);
        const item = song === undefined ? undefined : rowOf(song);
        return item === undefined ? [] : [{ item, countedPlays }];
      }),
    );
  });

/** The songs played most in the map's square [cell], as of [now]. */
export const statsHourSongs = <E>(
  store: HabitSongReads<E> & {
    readonly habitHourPlays: (cell: number, now: number) => Effect.Effect<readonly HabitPlay[], E>;
  },
  cell: number,
  now = Date.now,
): Effect.Effect<readonly Ranked<StatsSong>[], E> =>
  Effect.gen(function* () {
    const plays = yield* store.habitHourPlays(cell, now());
    return (yield* rowsOf(store, [habitHourSongs(plays)]))[0]!;
  });

/** Stats' Habits page as of [now]. */
export const statsHabitsPage = <E>(
  store: StatsHabitsReads<E>,
  now = Date.now,
): Effect.Effect<StatsHabitsPage, E> =>
  Effect.gen(function* () {
    const { parts, ...habits } = statsHabits(yield* store.statsHabitsInput(now()));
    const rankings = yield* rowsOf(
      store,
      parts.map(({ songs }) => songs),
    );
    return {
      ...habits,
      parts: parts.flatMap(({ id }, at) => {
        const songs = rankings[at]!;
        return songs.length === 0 ? [] : [{ id, songs }];
      }),
    };
  });
