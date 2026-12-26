/**
 * The artists on a genre's page in Stats: the plays of its songs alone, credited and ranked as
 * Stats' artist ranking credits every song's (`playedEntityTotals`). Kept free of Expo so the
 * store tests run it against a real SQLite (`testDatabase.ts`).
 */
import { finishSteps, videoAlias, type StatsWindow, type TrackRef } from "@wave/core";
import { sql, type SQL } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { keptTotalsSettled, rankedKeptArtists, type KeptTotal } from "./keptPlayTotals.ts";
import {
  playedTotalsSteps,
  summedTotalsRows,
  type PlayedArtist,
  type PlayedEntityTotal,
  type PlayedTotalsRead,
} from "./playedEntities.ts";
import { songPlaysIn } from "./stats.ts";

/** The song ids of the ranked songs [refs]: a file's song, and the song a video streams. */
const songIdsOf = (refs: readonly TrackRef[]): SQL => {
  const files = refs.flatMap((ref) => (ref.kind === "library" ? [ref.id] : []));
  const videos = refs.flatMap((ref) => (ref.kind === "yt" ? [videoAlias(ref.videoId)] : []));
  return sql`SELECT song_id FROM song_files
      WHERE track_id IN (SELECT value FROM json_each(${JSON.stringify(files)}))
    UNION SELECT song_id FROM song_aliases
      WHERE alias IN (SELECT value FROM json_each(${JSON.stringify(videos)}))`;
};

/**
 * What `playedTotalsSteps` works out the artists of the ranked songs [refs] over [window] from:
 * the kept credits, or the plays while those settle.
 */
export const rankedSongArtistsRead = (
  db: LibraryDatabase,
  window: StatsWindow,
  refs: readonly TrackRef[],
): PlayedTotalsRead => {
  const songs = songIdsOf(refs);
  if (!keptTotalsSettled(db)) return summedTotalsRows(db, window, false, songs);
  const totals = db.all<KeptTotal>(sql`
    SELECT c.entity AS "entity", sum(c.weight * plays.plays) AS "countedPlays",
      sum(c.weight * plays.listened) AS "listenedMs", max(plays.latest) AS "latestPlayAt"
    FROM (${songPlaysIn(window, songs)}) AS plays
    CROSS JOIN play_credits AS c ON c.song = 's:' || plays.song_id AND c.kind = 'artist'
    GROUP BY c.entity`);
  return { kept: { albums: [], artists: rankedKeptArtists(db, totals) } };
};

/** The artists of the ranked songs [refs] by their counted plays over [window], most played first. */
export const rankedSongArtists = (
  db: LibraryDatabase,
  window: StatsWindow,
  refs: readonly TrackRef[],
): readonly PlayedEntityTotal<PlayedArtist>[] =>
  finishSteps(playedTotalsSteps(rankedSongArtistsRead(db, window, refs))).artists;
