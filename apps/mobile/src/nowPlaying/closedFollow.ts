import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";

type Subscribe = (listener: () => void) => () => void;

/**
 * How long playback stays quiet before a closed sheet catches up with what changed (#2237). A
 * skip burst, a crossfade or a song starting is over by then, and the next open still finds the
 * playing song drawn.
 */
export const CLOSED_CATCH_UP_MS = 400;

// One catch-up for every closed reader, so the sheet and its player render once, together.
let generation = 0;
let pending: ReturnType<typeof setTimeout> | undefined;
const behind = new Set<() => void>();

/** Whether a finger is on Wave (`fingerDown`), and each time it goes down or lifts. */
export interface Finger {
  readonly isDown: () => boolean;
  readonly subscribe: (listener: () => void) => () => void;
}

let finger: Finger | null = null;
let stopLift: (() => void) | undefined;

/**
 * Holds the catch-up while [touching] says a finger is down (#2247): a scroll, a drag or a hold
 * never gets the closed player rendered and drawn under it. After the lift, playback and the
 * finger must be quiet for [CLOSED_CATCH_UP_MS] again, so a fling's motion settles first.
 * Returns the release.
 */
export const closedCatchUpWaitsFor = (touching: Finger): (() => void) => {
  finger = touching;
  return () => {
    if (finger !== touching) return;
    finger = null;
    if (stopLift === undefined) return;
    stopLift();
    stopLift = undefined;
    // A catch-up held for the lift isn't lost: it waits for quiet again.
    skipped();
  };
};

/** `closedCatchUpWaitsFor` [touching] while the calling component is mounted. */
export const useClosedCatchUpWaitsFor = (touching: Finger): void =>
  useEffect(() => closedCatchUpWaitsFor(touching), [touching]);

const catchUp = (): void => {
  pending = undefined;
  if (finger?.isDown()) {
    waitForLift(finger);
    return;
  }
  generation += 1;
  for (const listener of behind) listener();
};

const skipped = (): void => {
  if (pending !== undefined) clearTimeout(pending);
  pending = setTimeout(catchUp, CLOSED_CATCH_UP_MS);
};

const waitForLift = (touching: Finger): void => {
  if (stopLift !== undefined) return;
  stopLift = touching.subscribe(() => {
    if (touching.isDown()) return;
    stopLift?.();
    stopLift = undefined;
    skipped();
  });
};

/** Closed, a change only restarts the wait; the readers hear the catch-up. */
const followLater =
  (subscribe: Subscribe): Subscribe =>
  (listener) => {
    behind.add(listener);
    const stop = subscribe(skipped);
    return () => {
      behind.delete(listener);
      stop();
    };
  };

/**
 * [read] of a store, followed as it changes only while Now Playing is [shown] (#1547). Closed, a
 * song change, a play, a pause or a failure renders nothing of the closed sheet or its player
 * when it happens: the hook keeps the value it last showed, and reads the store again once
 * playback has been quiet for [CLOSED_CATCH_UP_MS]. That one render draws the new song out of
 * sight, so an open doesn't render and draw it between the tap and its frames (#2237). Opening
 * before then reads the store in the open's first commit.
 *
 * Closed, a change of [key] also reads the store at once: the sheet keys it on whether anything
 * plays, so playback starting mounts the player behind the closed sheet (an open then only
 * updates it) and playback ending takes it away.
 */
export const useFollowWhileShown = <T>(
  subscribe: Subscribe,
  read: () => T,
  shown: boolean,
  key?: unknown,
): T => {
  const held = useRef<{ value: T; key: unknown; generation: number } | null>(null);
  // oxlint-disable-next-line react/refs -- a lazy first value, read once.
  if (held.current === null) held.current = { value: read(), key, generation };
  const later = useMemo(() => followLater(subscribe), [subscribe]);
  const value = useSyncExternalStore(shown ? subscribe : later, () => {
    const last = held.current!;
    const follow = shown || !Object.is(last.key, key) || last.generation !== generation;
    return follow ? read() : last.value;
  });
  useLayoutEffect(() => {
    held.current = { value, key, generation };
  });
  return value;
};
