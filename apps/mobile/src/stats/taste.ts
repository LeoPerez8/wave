import { songRows, type Ranked, type StatsSong } from "@wave/client/db/statsQueries";
import {
  decadeSongs,
  longListBurstPace,
  playedReleaseKeysSteps,
  playsByDecade,
  releaseYearsSteps,
  statsDevices,
  statsLibraryHeard,
  statsMusicalAge,
  statsWindow,
  type PlaysByDecade,
  type QueueContext,
  type StatsDevice,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { useEffect, useMemo } from "react";

import { useLastDefined, useLocalDay } from "@/home/useLocalDay";
import { freeTurnEffect, screenTurnEffect } from "@/lib/backgroundWork";
import { namedWork, runSteps } from "@/lib/stepped";
import { LibraryStore } from "@/library/LibraryStore";
import { releaseAnswers } from "@/library/releaseAnswers";
import {
  keepRecentlyOpened,
  libraryQuery,
  libraryQueryInSight,
  useLibraryQuery,
} from "@/library/sharedQueries";
import { typedReleaseDates } from "@/library/typedReleaseDates";

/** What was heard on a device, its top songs' rows loaded. */
export interface HeardOnDevice extends Omit<StatsDevice, "songs"> {
  readonly songs: readonly Ranked<StatsSong>[];
  /** What tapping one of them plays. */
  readonly context: QueueContext;
}

/** What Taste and Library shows; a part with too little to say is null, or empty. */
export interface StatsTaste {
  readonly age: number | null;
  readonly decades: PlaysByDecade | null;
  readonly library: ReturnType<typeof statsLibraryHeard>;
  readonly devices: readonly HeardOnDevice[];
}

const READS = { plays: true, tracks: true } as const;
/** What dates the songs heard: a stream's typed or found date changes no track. */
const DATED_READS = { ...READS, releaseDates: true } as const;
/** How the pages that list every song they have pace their reads. */
const LONG_LIST = { burstPace: (songs: readonly unknown[]) => longListBurstPace(songs.length) };

/**
 * The turn between slices of [key]'s read: a screen in sight is waiting for it, so it takes the
 * next turn while the listener keeps touching the page (#2957); a kept query off screen waits for
 * a free turn again (#2961).
 */
const readTurn = (key: string) =>
  Effect.suspend(() => (libraryQueryInSight(key) ? screenTurnEffect : freeTurnEffect));

/**
 * Every song heard with the year it came out (Core's `releaseYearsSteps`), over all time. A song's
 * names are folded to find its date, so thousands go in slices, a turn each: the page is blank
 * until they are done, so they never wait for the listener to stop touching it (#2957).
 */
const releasedSongs = (key: string) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const now = Date.now();
    const played = yield* store.playedReleases(statsWindow("all", now));
    const keys = yield* runSteps(playedReleaseKeysSteps(played), readTurn(key));
    yield* Effect.promise(() => releaseAnswers.warm(keys, () => true).catch(() => false));
    return yield* runSteps(
      releaseYearsSteps(
        played,
        typedReleaseDates.get(),
        releaseAnswers.read,
        new Date(now).getFullYear(),
      ),
      readTurn(key),
    );
  }).pipe(namedWork("Stats release years"));

/** The rows of [songs], in their order, each with its counted plays. */
const rowsOf = (songs: readonly { readonly id: number; readonly countedPlays: number }[]) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const shown = yield* store.shownSongs(songs.map(({ id }) => id));
    const rowOf = yield* songRows(store, [...shown.values()]);
    return songs.flatMap(({ id, countedPlays }): Ranked<StatsSong>[] => {
      const song = shown.get(id);
      const item = song === undefined ? undefined : rowOf(song);
      return item === undefined ? [] : [{ item, countedPlays }];
    });
  });

const readTaste = (key: string) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const released = yield* releasedSongs(key);
    const now = Date.now();
    const history = yield* store.statsTasteHistory(now);
    const devices = yield* Effect.forEach(statsDevices(history.devices), (heard) =>
      Effect.map(rowsOf(heard.songs), (songs): HeardOnDevice => ({
        ...heard,
        songs,
        context: { kind: "stats", id: `device-${heard.device}` },
      })),
    );
    return {
      age: statsMusicalAge(released, new Date(now).getFullYear()),
      decades: playsByDecade(released),
      library: statsLibraryHeard(history.library),
      devices,
    };
  });

/**
 * What Taste and Library shows, or undefined while first read: once its card or the page shows. The age is
 * worked out from today, so the local day is in its key.
 */
export const useStatsTaste = (): StatsTaste | undefined => {
  const { day } = useLocalDay();
  const key = `stats:taste:${day}`;
  const tasteQuery = useMemo(
    () => libraryQuery<StatsTaste>(key, DATED_READS, readTaste(key)),
    [key],
  );
  useEffect(() => keepRecentlyOpened(tasteQuery), [tasteQuery]);
  return useLastDefined(useLibraryQuery<StatsTaste | undefined>(tasteQuery, undefined));
};

/** The songs of the decade starting in [decade], most played first; undefined while first read. */
export const useStatsDecade = (
  decade: number | undefined,
): readonly Ranked<StatsSong>[] | undefined => {
  const key = `stats:decade:${decade}`;
  const decadeQuery = useMemo(
    () =>
      libraryQuery<readonly Ranked<StatsSong>[]>(
        key,
        DATED_READS,
        decade === undefined
          ? Effect.succeed([])
          : Effect.flatMap(releasedSongs(key), (songs) => rowsOf(decadeSongs(songs, decade))),
        LONG_LIST,
      ),
    [key, decade],
  );
  useEffect(() => keepRecentlyOpened(decadeQuery), [decadeQuery]);
  return useLibraryQuery<readonly Ranked<StatsSong>[] | undefined>(decadeQuery, undefined);
};

const neverPlayedQuery = libraryQuery<readonly Ranked<StatsSong>[]>(
  "stats:neverPlayed",
  READS,
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const ids = yield* store.neverPlayedSongs;
    const rows = new Map((yield* store.songsByIds(ids)).map((track) => [track.id, track]));
    return ids.flatMap((id): Ranked<StatsSong>[] => {
      const track = rows.get(id);
      return track === undefined ? [] : [{ item: { source: "library", track }, countedPlays: 0 }];
    });
  }),
  LONG_LIST,
);

/** The Library's songs never heard, by title; undefined while first read. */
export const useNeverPlayed = (): readonly Ranked<StatsSong>[] | undefined => {
  useEffect(() => keepRecentlyOpened(neverPlayedQuery), []);
  return useLibraryQuery<readonly Ranked<StatsSong>[] | undefined>(neverPlayedQuery, undefined);
};
