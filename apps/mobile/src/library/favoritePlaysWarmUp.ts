import type { SongSort } from "@wave/core";

/**
 * Favorites' Last played read ahead (#2406), so Favorites opens in the current order without
 * waiting on the play read: with that sort saved, the read runs once as startup's background
 * work and again after each change that makes it due ([onChanged]: a counted play ended, plays
 * were imported, pulled or moved between songs), each time on a free turn ([later]), so the
 * store keeps its result (`keptFavoritePlays`) before Favorites is next opened. Changes while a
 * read waits for its turn share it. With any other sort saved when the turn comes nothing is
 * read. A read that fails leaves Favorites to read when opened. Returns the stop.
 */
export const keepFavoritePlaysAhead = ({
  saved,
  read,
  onChanged,
  later,
}: {
  /** Favorites' saved sort, as it is now. */
  readonly saved: () => SongSort;
  readonly read: () => Promise<unknown>;
  /** Subscribes to the read falling due; returns the unsubscribe. */
  readonly onChanged: (listener: () => void) => () => void;
  /** Runs its argument on a free turn; returns the cancel. */
  readonly later: (run: () => void) => () => void;
}): (() => void) => {
  let waiting = false;
  let cancel = (): void => {};
  const schedule = (): void => {
    if (waiting) return;
    waiting = true;
    cancel = later(() => {
      waiting = false;
      if (saved().key === "lastPlayed") void read().catch(() => {});
    });
  };
  schedule();
  const unsubscribe = onChanged(schedule);
  return () => {
    unsubscribe();
    if (waiting) cancel();
    waiting = false;
  };
};
