import { songRows, type Ranked, type StatsSong } from "@wave/client/db/statsQueries";
import {
  decadeSongs,
  playedReleaseKeys,
  playsByDecade,
  releaseYearsSteps,
  statsMusicalAge,
  statsWindow,
  type PlaysByDecade,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { useEffect, useMemo } from "react";

import { freeTurnEffect } from "@/lib/backgroundWork";
import { namedWork, runSteps } from "@/lib/stepped";
import { LibraryStore } from "@/library/LibraryStore";
import { releaseAnswers } from "@/library/releaseAnswers";
import { keepRecentlyOpened, libraryQuery, useLibraryQuery } from "@/library/sharedQueries";
import { typedReleaseDates } from "@/library/typedReleaseDates";

/** What Taste and Library shows; a part with too little to say is null. */
export interface StatsTaste {
  readonly age: number | null;
  readonly decades: PlaysByDecade | null;
}

const READS = { plays: true, tracks: true } as const;

/**
 * Every song heard with the year it came out (Core's `releaseYearsSteps`), over all time. A song's
 * names are folded to find its date, so thousands go in slices between frames.
 */
const releasedSongs = Effect.gen(function* () {
  const store = yield* LibraryStore;
  const now = Date.now();
  const played = yield* store.playedReleases(statsWindow("all", now));
  const keys = playedReleaseKeys(played);
  yield* Effect.promise(() => releaseAnswers.warm(keys, () => true).catch(() => false));
  return yield* runSteps(
    releaseYearsSteps(
      played,
      typedReleaseDates.get(),
      releaseAnswers.read,
      new Date(now).getFullYear(),
    ),
    freeTurnEffect,
  );
}).pipe(namedWork("Stats release years"));

const tasteQuery = libraryQuery<StatsTaste>(
  "stats:taste",
  READS,
  Effect.map(releasedSongs, (songs) => ({
    age: statsMusicalAge(songs, new Date().getFullYear()),
    decades: playsByDecade(songs),
  })),
);

/** What Taste and Library shows, or undefined while first read: only once the page opens. */
export const useStatsTaste = (): StatsTaste | undefined => {
  useEffect(() => keepRecentlyOpened(tasteQuery), []);
  return useLibraryQuery<StatsTaste | undefined>(tasteQuery, undefined);
};

const readDecade = (decade: number) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const songs = decadeSongs(yield* releasedSongs, decade);
    const shown = yield* store.shownSongs(songs.map(({ id }) => id));
    const rowOf = yield* songRows(store, [...shown.values()]);
    return songs.flatMap(({ id, countedPlays }): Ranked<StatsSong>[] => {
      const song = shown.get(id);
      const item = song === undefined ? undefined : rowOf(song);
      return item === undefined ? [] : [{ item, countedPlays }];
    });
  });

/** The songs of the decade starting in [decade], most played first; undefined while first read. */
export const useStatsDecade = (decade: number): readonly Ranked<StatsSong>[] | undefined => {
  const decadeQuery = useMemo(
    () => libraryQuery(`stats:decade:${decade}`, READS, readDecade(decade)),
    [decade],
  );
  useEffect(() => keepRecentlyOpened(decadeQuery), [decadeQuery]);
  return useLibraryQuery<readonly Ranked<StatsSong>[] | undefined>(decadeQuery, undefined);
};
