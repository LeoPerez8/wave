import { dislikesReadNow, loadDislikes } from "./dislikes";
import { loadStars, starsReadNow } from "./favorites";

/**
 * Whether a song's menu can plan its entries from memory now: the stars, the pending
 * favorites and the dislikes have been read. Until they are, its opener reads them first, so
 * the card opens with the Favorite and Dislike it keeps (#1643).
 */
export const songStatesRead = (): boolean => starsReadNow() && dislikesReadNow();

/** Reads the stars, the favorites without a file and the dislikes a song's menu plans from. */
export const readSongStates = (): Promise<void> =>
  // One that fails to read plans as none: the menu still opens.
  Promise.all([loadStars(), loadDislikes()]).then(
    () => undefined,
    () => undefined,
  );
