/**
 * Home's reads kept ready in memory from startup (#1353, built on #1352's
 * `keepReady`): coming back to Home, or a section mounting, draws what memory
 * holds and reads nothing first. Home's own lists, its Stats facts and the
 * Library's counts are kept with the Library's pages (`readyLibraryQueries`:
 * `readHomeAdded`, `readHomePlays`, `readHomeFavorites`, `readListeningSums`).
 *
 * Bounds (Performance rule 12): Most played albums and artists (a Stats top
 * and five artists), From your library (the playlists' rows), In your
 * orbit's ranking (at most nine songs shown, from one recent ranking),
 * Made for you's songs added in the last 30 days (Just arrived has no limit)
 * with its new releases' Library albums (up to 20 artists' last 30 days),
 * its light listening read while Forgotten favorites or Never played follows
 * Wave's own rules (one small row per song either can pick; their full rows,
 * at most 100, are read once picked)
 * and Throwbacks' read (`madeForYouThrowbacksQuery`: the oldest counted play
 * and the counted plays inside its steps' weeks; 25 full rows a step, read
 * once picked), every song's light row (and, apart, its keys) while a smart playlist follows the
 * owner's rules (their picks' full rows read once picked), each one query for today's local day. The Magic Queue's pages are kept for the
 * session where they're drawn (`keptPages`, three pages of nine) and are the
 * ones the last start drew at a cold start.
 */
import { localDay } from "@wave/core";

import type { LibraryQuery } from "@/library/sharedQueries";
import {
  madeForYouListeningQuery,
  madeForYouQuery,
  madeForYouThrowbacksQuery,
  smartPlaylistSongsQuery,
  smartSongTagsQuery,
} from "@/madeForYou/madeForYou";
import { needsMadeForYouListening, needsSmartPlaylistSongs } from "@/madeForYou/madeForYouInputs";
import { smartRulesNow } from "@/madeForYou/smartRules";
import { dontPlayExplicit } from "@/settings/dontPlayExplicit";

import { fromYourLibraryQuery } from "./fromYourLibrary";
import { mostListenedRecentlyQuery } from "./mostListenedRecently";
import { readMostPlayed } from "./mostPlayedOfAllTime";

/** Home's queries to keep, for today's local day and Don't play explicit as it is now. */
export const homeReadyQueries = (): readonly LibraryQuery<unknown>[] => {
  const day = localDay(Date.now());
  const smartRules = smartRulesNow();
  return [
    mostListenedRecentlyQuery(day, dontPlayExplicit()),
    readMostPlayed,
    fromYourLibraryQuery(day),
    madeForYouQuery(day),
    // Forgotten favorites' and Never played's light read, while one follows Wave's own rules.
    ...(needsMadeForYouListening({ smartRules }) ? [madeForYouListeningQuery(day)] : []),
    madeForYouThrowbacksQuery(day),
    // Every song's light row, only while a smart playlist follows the owner's rules.
    ...(needsSmartPlaylistSongs({ smartRules })
      ? [smartPlaylistSongsQuery(day), smartSongTagsQuery]
      : []),
  ] as readonly LibraryQuery<unknown>[];
};
