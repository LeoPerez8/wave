/**
 * Listening now in Other orbits (spec #2134): what the other public accounts last started, as
 * the sync service serves it (`GET /v1/listening`). Home reads it when it comes into focus and
 * every 60 seconds while it stays in sight, never in the background, when Core says a read is
 * due (`listeningReadDue`). What a read gives is kept in memory only, never synced or stored; a
 * failed read keeps nothing, so no line shows until the next read. Core decides each line and
 * the order (`otherOrbitsShown`); signing out forgets what was read.
 */
import { LISTENING_READ_MS, listeningReadDue, type KeptListening } from "@wave/core";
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

/** After a read that failed: no read before then (ms since the epoch). */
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

const current = (): KeptListening | null => kept;

/** What was last read, outside React (Edit's sheet). */
export const listeningNow = current;

/** Reads Listening now when signed in and a read is due; a read for another account is dropped. */
const readIfDue = (): void => {
  const started = Date.now();
  if (waveSignedInNow() !== true) return;
  if (!listeningReadDue(kept, { now: started, reading, retryAt })) return;
  reading = true;
  const reader = waveAccountNow();
  const failed = (): void => {
    retryAt = started + LISTENING_READ_MS;
    keepListening(null);
  };
  void orbits
    .listening()
    .then((result) => {
      // Signed out, or into another account, while it was read: what it gave isn't this account's.
      if (waveSignedInNow() !== true || waveAccountNow() !== reader) return;
      if (result.type !== "done") return failed();
      retryAt = null;
      // When the read started: the service's time is aged from it, and the next read is due 60 s on.
      keepListening({ readAt: started, served: result.value });
    })
    .catch(failed)
    .finally(() => {
      reading = false;
    });
};

/** Whether Listening now follows the sign-in (from Home's first focus on). */
let following = false;

/** Forgets what was read when the account signs out or changes to another. */
const follow = (): void => {
  if (following) return;
  following = true;
  let was = waveAccountNow();
  subscribeWaveSignedIn(() => {
    const now = waveAccountNow();
    if (now === was) return;
    const left = was !== null;
    was = now;
    // Signing in from signed out leaves nothing to forget: nothing is read signed out.
    if (!left) return;
    retryAt = null;
    keepListening(null);
  });
};

/**
 * What Listening now last read, reading it on Home's focus and every 60 seconds while Home is
 * in sight (focused, not under Now Playing, the app in front).
 */
export const useListeningNow = (): KeptListening | null => {
  const sight = useScreenSight();
  useFocusEffect(
    useCallback(() => {
      follow();
      readIfDue();
      return everyWhileInSight(sight, LISTENING_READ_MS, readIfDue);
    }, [sight]),
  );
  return useSyncExternalStore(subscribe, current);
};
