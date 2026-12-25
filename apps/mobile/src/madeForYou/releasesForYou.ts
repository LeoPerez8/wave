/**
 * New releases for you's lookup (spec #2420, decision 2): the 20 artists the
 * owner played most in the last 14 days (Core's `releasesForYouArtists`),
 * followed or not, and their recent releases through the release lookup for
 * any artist (`lookUpArtistReleases`). What it gives is kept on the phone,
 * unsynced, so Home and the page show it at once and offline; the lookup runs
 * again when Core says it's due (`releasesForYouDue`: 24 hours after the
 * last), on Home coming into focus and in the daily task. Offline it doesn't
 * run, so the kept list stays until a lookup answers.
 */
import {
  parseKeptReleasesForYou,
  releasesForYouArtists,
  releasesForYouDue,
  releasesForYouWindow,
  RELEASES_FOR_YOU_ARTISTS,
  storedKeptReleasesForYou,
  type KeptReleasesForYou,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";

import { lookUpArtistReleases } from "@/home/artistReleases";
import { homeTurnOf } from "@/home/homeWork";
import { settledTurnEffect } from "@/lib/backgroundWork";
import { persistedSetting } from "@/lib/persistedSetting";
import { namedWork } from "@/lib/stepped";
import { asBackgroundReads } from "@/library/backgroundReads";
import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { online } from "@/native/waveNative";

/** The last lookup's releases; null before the first answered. */
const kept = persistedSetting<KeptReleasesForYou | null>({
  key: "madeForYou.releasesForYou",
  read: parseKeptReleasesForYou,
  write: storedKeptReleasesForYou,
  asyncWrite: true,
});

/** The kept lookup now; null before the first answered. */
export const keptReleasesForYouNow = kept.get;

/** The kept lookup (null before the first answered); re-renders when a lookup answers. */
export const useKeptReleasesForYou = kept.useValue;

/** Keeps [releases] as a lookup's answer (the canvas's made-up releases). */
export const keepReleasesForYou = kept.set;

/** A lookup going on: Home coming back into focus meanwhile doesn't start another. */
let running: Promise<void> | null = null;

/**
 * The lookup itself: today's 20 artists, their releases, and the follow
 * feed's hidden ones, kept with the time it ran.
 */
const lookup = Effect.gen(function* () {
  const now = Date.now();
  const store = yield* LibraryStore;
  const totals = yield* store.playedArtistTotals(
    releasesForYouWindow(now),
    RELEASES_FOR_YOU_ARTISTS,
  );
  const artists = releasesForYouArtists(totals).map((total) => ({ name: total.item.name }));
  const found = artists.length === 0 ? [] : yield* lookUpArtistReleases(artists);
  const { hidden } = yield* store.followReleaseCache;
  kept.set({ ranAt: now, releases: found.flatMap((artist) => artist.releases), hidden });
}).pipe(namedWork("New releases for you"));

/**
 * Runs the lookup when it's due and the phone is online, once at a time;
 * [before] is what waits first (Home's settled turn on Home). A failed lookup
 * keeps what was kept and is tried again the next time.
 */
const run = (before: Effect.Effect<void>): Promise<void> => {
  if (running !== null) return running;
  if (!releasesForYouDue(kept.get()?.ranAt ?? null, Date.now()) || !online())
    return Promise.resolve();
  running = appRuntime
    .runPromise(before.pipe(Effect.andThen(lookup), asBackgroundReads))
    .catch((error: unknown) => console.warn("[wave] New releases for you's lookup failed", error))
    .finally(() => {
      running = null;
    });
  return running;
};

/** The daily task's run (`followCheckTask.ts`): Wave may be closed, nothing waits for Home. */
export const runReleasesForYou = (): Promise<void> => run(Effect.void);

/** Runs the lookup if due once Home has settled: each focus of Home. */
const refreshReleasesForYou = (): void => {
  void run(homeTurnOf(settledTurnEffect).pipe(namedWork("New releases for you")));
};

/** Each focus of the calling screen (Home) checks whether the lookup is due. */
export const useReleasesForYouRefresh = (): void => {
  useFocusEffect(useCallback(() => refreshReleasesForYou(), []));
};

/** A lookup that never ends, so nothing starts another: the canvas's loading page. */
export const holdReleasesForYou = (): void => {
  running = new Promise(() => {});
};

/**
 * Gives the kept list the follow feed's hidden releases as they are now: after a Hide, its Undo
 * and a change from the Wave account.
 */
export const rereadHiddenReleasesForYou = async (): Promise<void> => {
  if (kept.get() === null) return;
  try {
    const { hidden } = await appRuntime.runPromise(
      Effect.flatMap(LibraryStore, (store) => store.followReleaseCache),
    );
    const now = kept.get();
    if (now !== null) kept.set({ ...now, hidden });
  } catch (error) {
    console.warn("[wave] New releases for you couldn't read the hidden releases", error);
  }
};
