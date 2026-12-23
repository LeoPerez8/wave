import { openNowPlaying } from "./sheet";

const listeners = new Set<() => void>();
let requestedBeforeMount = false;

/** Toggles Now Playing's Lyrics view, opening the sheet first when called from the mini player. */
export const openPlayingLyrics = (): void => {
  if (listeners.size === 0) requestedBeforeMount = true;
  else for (const listener of listeners) listener();
  openNowPlaying();
};

/**
 * A Lyrics request from Queue reveals the player page, on Lyrics: already open there, out of
 * sight, they stay. Elsewhere it switches the view.
 */
export const showPlayingLyrics = (
  screen: "player" | "queue" | "related",
  lyricsShown: boolean,
  showPlayer: () => void,
  toggleLyrics: () => void,
): void => {
  if (screen === "queue") {
    showPlayer();
    if (lyricsShown) return;
  }
  toggleLyrics();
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
