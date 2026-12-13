import { useLayoutEffect, useRef, useSyncExternalStore } from "react";

type Subscribe = (listener: () => void) => () => void;

/** Closed, the sheet listens to nothing. */
const followNothing: Subscribe = () => () => {};

/**
 * [read] of a store, followed only while Now Playing is [shown] (#1547). Closed, it doesn't
 * subscribe to the store at all and keeps the value it last showed, so a song change, a play,
 * a pause or a failure renders nothing of the closed sheet or its player. Opening reads the
 * store again, so the open's first commit shows what is playing.
 *
 * Closed, a change of [key] also reads the store once: the sheet keys it on whether anything
 * plays, so playback starting mounts the player behind the closed sheet (an open then only
 * updates it) and playback ending takes it away.
 */
export const useFollowWhileShown = <T>(
  subscribe: Subscribe,
  read: () => T,
  shown: boolean,
  key?: unknown,
): T => {
  const held = useRef<{ value: T; key: unknown } | null>(null);
  // oxlint-disable-next-line react/refs -- a lazy first value, read once.
  if (held.current === null) held.current = { value: read(), key };
  // oxlint-disable-next-line react/refs -- the held value is this store's snapshot while closed.
  const follow = shown || !Object.is(held.current.key, key);
  const value = useSyncExternalStore(
    shown ? subscribe : followNothing,
    // oxlint-disable-next-line react/refs -- the held value is this store's snapshot while closed.
    follow ? read : () => held.current!.value,
  );
  useLayoutEffect(() => {
    held.current = { value, key };
  });
  return value;
};
