/**
 * What Stats' Discovery page is worked out from (Core's `discovery`): the period's songs, artists
 * and play contexts, in one read. The plays counted are Wave's own, since an import's dates are
 * made up; whether a song or artist was heard before takes every play, imports included.
 */
import type {
  DiscoveryArtistPlays,
  DiscoveryPlays,
  DiscoverySongPlays,
  StatsWindow,
} from "@wave/core";
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import {
  playedArtistFirstPlays,
  playedArtistTotals,
  type PlayedArtist,
  type PlayedEntityTotal,
} from "./playedEntities.ts";
import { firstPlaySql, songFileSql } from "./songs.ts";
import { endedPlaysSql } from "./statsSongs.ts";

export type DiscoveredArtist = PlayedEntityTotal<PlayedArtist> & DiscoveryArtistPlays;

const songsHeard = (db: LibraryDatabase, from: number, to: number): DiscoverySongPlays[] =>
  db.all<DiscoverySongPlays>(sql`SELECT heard.song_id AS "songId", heard.latest AS "latest", plays AS "countedPlays",
      ${firstPlaySql(sql`heard.song_id`, true)} AS "firstHeard"
    FROM (SELECT song_id, max(started_at) AS latest, count(*) AS plays FROM play_events
      WHERE counted AND NOT removed AND imported_from IS NULL AND song_id IS NOT NULL
        AND started_at BETWEEN ${from} AND ${to}
      GROUP BY song_id) AS heard`);

/** The title of the song played at each of [starts], by the play's start. */
const titlesPlayedAt = (db: LibraryDatabase, starts: readonly number[]): Map<number, string> =>
  new Map(
    db
      .all<{ startedAt: number; title: string }>(
        sql`SELECT e.started_at AS "startedAt", coalesce(
            (SELECT title FROM tracks WHERE tracks.id = ${songFileSql(sql`e.song_id`)}),
            songs.title) AS "title"
          FROM json_each(${JSON.stringify(starts)}) AS wanted
          CROSS JOIN play_events AS e ON e.started_at = wanted.value
          JOIN songs ON songs.id = e.song_id
          WHERE e.counted AND NOT e.removed`,
      )
      .map(({ startedAt, title }) => [startedAt, title]),
  );

/** The artists played in [window] that were never heard before it. */
const artistsHeard = (
  db: LibraryDatabase,
  window: StatsWindow,
  from: number,
): DiscoveredArtist[] => {
  const artists = playedArtistTotals(db, window);
  if (artists.length === 0) return [];
  const heard = new Map(
    playedArtistFirstPlays(
      db,
      artists.map((artist) => artist.id),
      true,
    ).flatMap(({ id, firstPlayAt }) => (firstPlayAt >= from ? [[id, firstPlayAt] as const] : [])),
  );
  if (heard.size === 0) return [];
  const titles = titlesPlayedAt(db, [...heard.values()]);
  return artists.flatMap((artist) => {
    const firstHeard = heard.get(artist.id);
    return firstHeard === undefined
      ? []
      : [{ ...artist, firstHeard, firstSong: titles.get(firstHeard) ?? null }];
  });
};

const sourcesPlayed = (
  db: LibraryDatabase,
  from: number,
  to: number,
): DiscoveryPlays<DiscoveredArtist>["sources"] =>
  db
    .all<{
      kind: string | null;
      id: string | null;
      countedPlays: number;
      ended: number;
      skipped: number;
    }>(
      // A replayed mix's id names the mix; no other context's id says where its plays came from.
      sql`SELECT context_type AS "kind",
          CASE WHEN context_type = 'replay' THEN context_id END AS "id",
          sum(counted) AS "countedPlays",
          ${endedPlaysSql}
        FROM play_events
        WHERE NOT removed AND imported_from IS NULL AND started_at BETWEEN ${from} AND ${to}
        GROUP BY 1, 2`,
    )
    .map(({ kind, id, ...plays }) => ({
      ...plays,
      context: kind === null ? null : { kind, id },
    }));

export const discoveryPlays = (
  db: LibraryDatabase,
  window: StatsWindow,
): DiscoveryPlays<DiscoveredArtist> => {
  const from = window.from ?? 0;
  return {
    songs: songsHeard(db, from, window.to),
    artists: artistsHeard(db, window, from),
    sources: sourcesPlayed(db, from, window.to),
  };
};
