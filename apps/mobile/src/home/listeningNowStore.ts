/**
 * Listening now in Other orbits (spec #2134): what the other public accounts last started, as
 * the sync service serves it (`GET /v1/listening`). Home reads it each time it comes into focus
 * and every 60 seconds while it stays in sight, never in the background, when Core says a read
 * is due (`listeningReadDue`). What a read gives is kept in memory only, never synced or stored; a
 * failed read keeps nothing, so no line shows until the next read. Core decides each line and
 * the order (`otherOrbitsShown`); signing out forgets what was read.
 */
import {
  LISTENING_READ_MS,
  listeningReadDue,
  type KeptListening,
  type ListeningReadMoment,
} from "@wave/core";
import { useFocusEffect } from "expo-router";
import { useCallback, useSyncExternalStore } from "react";

import { useScreenSight } from "@/lib/screenSight";
import { everyWhileInSight } from "@/lib/sight";
import { orbits } from "@/sync/collaborations";
import { subscribeWaveSignedIn, waveAccountNow, waveSignedInNow } from "@/sync/waveSignedIn";

let kept: KeptListening | null = null;
const listeners = new Set<() => void>();

/** A read going on: Home coming back into focus meanwhile doesn't start another. */
let reading = false;

/** After a read that failed: no repeat read before then (ms since the epoch). */
let retryAt: number | null = null;

/** Keeps [value] as what was read (the canvas's made-up starts), telling Home. */
export const keepListening = (value: KeptListening | null): void => {
  kept = value;
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** What was last read, for React and outside it (Edit's sheet). */
export const keptListening = (): KeptListening | null => kept;

/**
 * Reads Listening now when signed in and Core says a read is due for [why] (Home coming into
 * focus, or the read that repeats while it stays in sight); a read for another account is dropped.
 */
const readIfDue = (why: ListeningReadMoment["why"]): void => {
  const started = Date.now();
  if (waveSignedInNow() !== true) return;
  if (!listeningReadDue(kept, { now: started, reading, retryAt, why })) return;
  reading = true;
  const reader = waveAccountNow();
  const keepNothing = (): void => {
    retryAt = started + LISTENING_READ_MS;
    keepListening(null);
  };
  void orbits
    .listening()
    .then((result) => {
      // Signed out, or into another account, while it was read: what it gave isn't this account's.
      if (waveSignedInNow() !== true || waveAccountNow() !== reader) return;
      if (result.type !== "done") return keepNothing();
      retryAt = null;
      // When the read started: the service's time is aged from it, and the next read is due 60 s on.
      keepListening({ readAt: started, served: result.value });
    })
    .catch(keepNothing)
    .finally(() => {
      reading = false;
    });
};

/** Whether Listening now watches the sign-in (from Home's first focus on). */
let watchingAccount = false;

/** Forgets what was read when the account signs out or changes to another. */
const watchAccount = (): void => {
  if (watchingAccount) return;
  watchingAccount = true;
  let account = waveAccountNow();
  subscribeWaveSignedIn(() => {
    const next = waveAccountNow();
    if (next === account) return;
    const signedOutOrSwitched = account !== null;
    account = next;
    // Signing in from signed out leaves nothing to forget: nothing is read signed out.
    if (!signedOutOrSwitched) return;
    retryAt = null;
    keepListening(null);
  });
};

const readOnRepeat = (): void => readIfDue("repeat");

/**
 * What Listening now last read, reading it each time Home comes into focus and every 60 seconds
 * while Home is in sight (focused, not under Now Playing, the app in front).
 */
export const useListeningNow = (): KeptListening | null => {
  const sight = useScreenSight();
  useFocusEffect(
    useCallback(() => {
      watchAccount();
      readIfDue("focus");
      return everyWhileInSight(sight, LISTENING_READ_MS, readOnRepeat);
    }, [sight]),
  );
  return useSyncExternalStore(subscribe, keptListening);
};
