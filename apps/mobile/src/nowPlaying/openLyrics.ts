import { openNowPlaying } from "./sheet";

const listeners = new Set<() => void>();
let requestedBeforeMount = false;

/** Toggles Now Playing's Lyrics view, opening the sheet first when called from the mini player. */
export const openPlayingLyrics = (): void => {
  if (listeners.size === 0) requestedBeforeMount = true;
  else for (const listener of listeners) listener();
  openNowPlaying();
};

/** Connects the sheet's Lyrics toggle to the playing song card. */
export const onPlayingLyricsRequested = (listener: () => void): (() => void) => {
  listeners.add(listener);
  if (requestedBeforeMount) {
    requestedBeforeMount = false;
    listener();
  }
  return () => listeners.delete(listener);
};
