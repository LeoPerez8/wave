import { useLayoutEffect, useRef, useSyncExternalStore } from "react";

type Subscribe = (listener: () => void) => () => void;

/** Closed, the sheet listens to nothing. */
const followNothing: Subscribe = () => () => {};

/**
 * [read] of a store, followed only while Now Playing is [shown] (#1547). Closed, it doesn't
 * subscribe to the store at all and keeps the value it last showed, so a song change, a play or
 * a pause renders nothing of the closed sheet: rendering it in a song change, even deferred,
 * held the weak emulator's JS thread for 100–560 ms at a time. Opening reads the store again,
 * so the open's first commit shows what is playing.
 */
export const useFollowWhileShown = <T>(subscribe: Subscribe, read: () => T, shown: boolean): T => {
  const held = useRef<{ value: T } | null>(null);
  // oxlint-disable-next-line react/refs -- a lazy first value, read once.
  if (held.current === null) held.current = { value: read() };
  const value = useSyncExternalStore(
    shown ? subscribe : followNothing,
    // oxlint-disable-next-line react/refs -- the held value is this store's snapshot while closed.
    shown ? read : () => held.current!.value,
  );
  useLayoutEffect(() => {
    held.current = { value };
  });
  return value;
};
