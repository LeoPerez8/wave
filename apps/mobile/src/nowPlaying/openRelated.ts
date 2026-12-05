import { openNowPlaying } from "./sheet";

const listeners = new Set<() => void>();

/**
 * Opens Now Playing on its Related screen. Closed, the sheet rises already
 * on Related; already open, Related's panel rises over the current screen.
 */
export const openRelated = (): void => {
  for (const listener of listeners) listener();
  openNowPlaying();
};

/** Calls `listener` whenever `openRelated` asks for Related; returns the unsubscribe. */
export const onRelatedOpened = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
