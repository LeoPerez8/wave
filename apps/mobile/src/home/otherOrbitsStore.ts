/**
 * Home's Other orbits (spec #1965): the other accounts' summaries the sync
 * service serves (`GET /v1/orbits`), kept on the phone (not synced) so Home
 * shows them at once and offline, and read again in the background when Home
 * comes into focus and Core says a read is due (`otherOrbitsReadDue`: at most
 * every 10 minutes). Their songs' covers are kept beside them: the Library's
 * own by recording key, else the shared artwork lookup's for a song with no
 * video. What shows is Core's (`otherOrbitsShown`), from the synced choice
 * and Listening now's starts (`listeningNowStore`, read every 60 seconds).
 * Signing out forgets what was kept.
 */
import {
  OTHER_ORBITS_REFRESH_MS,
  otherOrbitsReadDue,
  otherOrbitsShown,
  parseKeptOtherOrbits,
  readOrbitCovers,
  storedKeptOtherOrbits,
  storedOrbitCovers,
  type KeptListening,
  type KeptOtherOrbits,
  type OrbitCoverFound,
  type OrbitSong,
  type OtherOrbitsShown,
  type ServedOrbit,
} from "@wave/core";
import { findSongCover } from "@wave/client/artworkLookup";
import { artworkUri } from "@wave/client/artworkUri";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { useFocusEffect } from "expo-router";
import { useCallback, useMemo } from "react";

import { settledTurnEffect } from "@/lib/backgroundWork";
import { withNetworkLog } from "@/lib/networkMeter";
import { persistedSetting } from "@/lib/persistedSetting";
import { namedWork } from "@/lib/stepped";
import { asBackgroundReads } from "@/library/backgroundReads";
import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { orbits } from "@/sync/collaborations";
import {
  subscribeWaveSignedIn,
  waveAccountNow,
  waveSignedIn,
  waveSignedInNow,
} from "@/sync/waveSignedIn";

import { homeTurnOf } from "./homeWork";
import { keptListening, useListeningNow } from "./listeningNowStore";
import { otherOrbitsChoice } from "./otherOrbitsChoice";

/** The served summaries as last read, with when. */
const kept = persistedSetting<KeptOtherOrbits | null>({
  key: "home.otherOrbits",
  read: parseKeptOtherOrbits,
  write: storedKeptOtherOrbits,
  asyncWrite: true,
});

/** The covers found for the kept songs, by recording key. */
const covers = persistedSetting<ReadonlyMap<string, OrbitCoverFound>>({
  key: "home.otherOrbitCovers",
  read: readOrbitCovers,
  write: storedOrbitCovers,
  asyncWrite: true,
});

/** A read going on: Home coming back into focus meanwhile doesn't start another. */
let reading = false;

/** After a read that failed: no read before then (ms since the epoch). */
let retryAt: number | null = null;

/** Whether the kept songs' covers were looked for since Wave started. */
let coversLooked = false;

/** Songs the artwork lookup was asked about since Wave started: each is asked once. */
const lookedUp = new Set<string>();

/** Lookups running at once, gentle on the service. */
const LOOKUPS_AT_ONCE = 3;
/** A lookup that takes longer than this has failed. */
const LOOKUP_TIMEOUT = "30 seconds";

/** The shared artwork lookup's cover of [song], or null when it finds none or fails. */
const lookUpCover = (song: OrbitSong) =>
  Effect.tryPromise((signal) =>
    findSongCover(
      {
        title: song.title,
        artist: song.credit,
        album: song.album,
        durationMs: song.durationMs ?? 0,
      },
      signal,
    ),
  ).pipe(
    Effect.timeout(LOOKUP_TIMEOUT),
    Effect.map((found) => found?.largeUrl ?? null),
    Effect.orElseSucceed(() => null),
  );

/**
 * Finds the covers of [served]'s songs: the Library's own song by recording
 * key, and for a song with neither that nor a video, the artwork lookup's
 * (asked once a launch; what it found before is kept).
 */
const findCovers = (served: readonly ServedOrbit[]) =>
  Effect.gen(function* () {
    const songs = served.flatMap((orbit) => orbit.summary.orbit);
    if (songs.length === 0) return;
    const store = yield* LibraryStore;
    const keys = [...new Set(songs.map((song) => song.recordingKey))];
    const tracks = yield* store.recordingTracks(keys);
    const ids = [...new Set([...tracks.values()].map((track) => track.id))];
    const rows = ids.length === 0 ? [] : yield* store.songsByIds(ids);
    const coverById = new Map(rows.map((row) => [row.id, artworkUri(row, "medium")]));
    const before = covers.get();
    const found = new Map<string, OrbitCoverFound>();
    const toLookUp: OrbitSong[] = [];
    for (const song of songs) {
      if (found.has(song.recordingKey)) continue;
      const track = tracks.get(song.recordingKey);
      const library = track === undefined ? undefined : coverById.get(track.id);
      const earlier = before.get(song.recordingKey)?.lookedUp;
      found.set(song.recordingKey, {
        ...(library === undefined ? {} : { library }),
        ...(earlier === undefined ? {} : { lookedUp: earlier }),
      });
      if (
        library === undefined &&
        song.videoId === null &&
        earlier === undefined &&
        !lookedUp.has(song.recordingKey)
      )
        toLookUp.push(song);
    }
    covers.set(found);
    if (toLookUp.length === 0) return;
    for (const song of toLookUp) lookedUp.add(song.recordingKey);
    const answers = yield* Effect.forEach(
      toLookUp,
      (song) => Effect.map(lookUpCover(song), (url) => [song.recordingKey, url] as const),
      { concurrency: LOOKUPS_AT_ONCE },
    );
    const next = new Map(covers.get());
    for (const [key, url] of answers) {
      const current = next.get(key);
      if (url !== null && current !== undefined) next.set(key, { ...current, lookedUp: url });
    }
    covers.set(next);
  });

/** Runs [work] on Home's settled turns as a background read; a failure is only logged. */
const inBackground = <A, E>(name: string, work: Effect.Effect<A, E, LibraryStore>) =>
  appRuntime.runPromise(
    homeTurnOf(settledTurnEffect).pipe(
      Effect.andThen(Effect.result(work)),
      namedWork(name),
      asBackgroundReads,
    ),
  );

const lookForCovers = (served: readonly ServedOrbit[]): void => {
  coversLooked = true;
  void inBackground("Other orbits covers", findCovers(served)).catch(() => {});
};

/** What a read gave, for its line in the app log. */
const readOutcome = (served: readonly ServedOrbit[]): string =>
  served.length === 1 ? "1 orbit" : `${served.length} orbits`;

/** A read that didn't come to the summaries (refused, failed or offline). */
class NotServed extends Error {}

/**
 * Reads the served summaries when a read is due, then looks for their covers.
 * What a read gives is kept only while the account it was read for is still
 * signed in; one that changed meanwhile reads again for the new account.
 */
const refresh = (): void => {
  const due = otherOrbitsReadDue(kept.get(), { now: Date.now(), reading, retryAt });
  if (!due) {
    if (!coversLooked) lookForCovers(kept.get()?.orbits ?? []);
    return;
  }
  reading = true;
  const reader = waveAccountNow();
  let readAgain = false;
  const read = withNetworkLog(
    "Other orbits read",
    Effect.tryPromise(() => orbits.list()).pipe(
      Effect.flatMap((result) =>
        result.type === "done"
          ? Effect.succeed(result.value)
          : Effect.fail(new NotServed(result.type)),
      ),
    ),
    readOutcome,
  );
  void inBackground("Other orbits read", read)
    .then((result) => {
      // Signed out, or into another account, while it was read: what it gave isn't this account's.
      if (waveSignedInNow() === false) return;
      if (waveAccountNow() !== reader) {
        readAgain = true;
        return;
      }
      if (Result.isSuccess(result)) {
        retryAt = null;
        kept.set({ readAt: Date.now(), orbits: result.success });
        lookForCovers(result.success);
      } else retryAt = Date.now() + OTHER_ORBITS_REFRESH_MS;
    })
    .catch(() => {
      retryAt = Date.now() + OTHER_ORBITS_REFRESH_MS;
    })
    .finally(() => {
      reading = false;
      if (readAgain && waveSignedInNow() === true) refresh();
    });
};

/** Whether Home follows the sign-in (from its first focus on). */
let following = false;

/** Forgets what was kept when the account signs out; a sign-in reads the new account's. */
const follow = (): void => {
  if (following) return;
  following = true;
  let was = waveSignedInNow();
  subscribeWaveSignedIn(() => {
    const now = waveSignedInNow();
    if (now === was) return;
    was = now;
    if (now === false) {
      kept.set(null);
      covers.set(new Map());
      retryAt = null;
    } else if (now === true) refresh();
  });
};

/** Home came into focus: reads the summaries when signed in and a read is due. */
const focus = (): void => {
  follow();
  void waveSignedIn().then((signedIn) => {
    if (signedIn) refresh();
  });
};

/** What Other orbits shows from [chosen], the kept summaries and Listening now, as of now. */
const shownFrom = (
  chosen: readonly string[],
  value: KeptOtherOrbits | null,
  listening: KeptListening | null,
): OtherOrbitsShown =>
  // The service never serves the account's own orbit or start, so nothing needs leaving out here.
  otherOrbitsShown({ chosen, served: value?.orbits ?? [], self: "", now: Date.now(), listening });

/** What Other orbits shows now, outside React (Edit's sheet). */
export const currentOtherOrbits = (): OtherOrbitsShown =>
  shownFrom(otherOrbitsChoice.get(), kept.get(), keptListening());

/** What Other orbits shows for [chosen] instead of the saved choice (Edit's sheet, before Done). */
export const otherOrbitsShownFor = (chosen: readonly string[]): OtherOrbitsShown =>
  shownFrom(chosen, kept.get(), keptListening());

/** Saves the people Other orbits shows, in order. */
export const setOtherOrbitsChoice = otherOrbitsChoice.set;

/** Keeps [value] as the served summaries (the canvas's made-up people). */
export const keepOtherOrbits = kept.set;

/** Keeps [value] as the kept songs' covers (the canvas's). */
export const keepOrbitCovers = covers.set;

/**
 * What Other orbits shows, from what's kept (never waiting on the network),
 * with the songs' covers and each person's Listening now line; each focus of
 * Home checks whether a read is due.
 */
export const useOtherOrbits = (): {
  readonly shown: OtherOrbitsShown;
  readonly covers: ReadonlyMap<string, OrbitCoverFound>;
} => {
  useFocusEffect(useCallback(() => focus(), []));
  const chosen = otherOrbitsChoice.useValue();
  const value = kept.useValue();
  const found = covers.useValue();
  const listening = useListeningNow();
  const shown = useMemo(() => shownFrom(chosen, value, listening), [chosen, value, listening]);
  return { shown, covers: found };
};

/**
 * The people's summaries and Other orbits' choice, from what's kept (never
 * waiting on the network): what DJ Jam's grid is worked out from (Core's
 * `jamPeople`), and whether any summaries are kept yet (none on a first run,
 * or after signing out, until a read lands). Each focus checks whether a read
 * is due, as Home's does.
 */
export const useOtherOrbitsSources = (): {
  readonly chosen: readonly string[];
  readonly served: readonly ServedOrbit[];
  readonly loaded: boolean;
} => {
  useFocusEffect(useCallback(() => focus(), []));
  const chosen = otherOrbitsChoice.useValue();
  const value = kept.useValue();
  return useMemo(
    () => ({ chosen, served: value?.orbits ?? [], loaded: value !== null }),
    [chosen, value],
  );
};
