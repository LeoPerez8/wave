import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";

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

const catchUp = (): void => {
  pending = undefined;
  generation += 1;
  for (const listener of [...behind]) listener();
};

const skipped = (): void => {
  if (pending !== undefined) clearTimeout(pending);
  pending = setTimeout(catchUp, CLOSED_CATCH_UP_MS);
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
