/**
 * Whether shuffle is on as the owner last asked, until the queue says so itself: turning it on can
 * read thousands of songs' plays or genres first, and the button answers the tap (#3358).
 */
import { makeExternalStore } from "@wave/client/externalStore";

import { afterPaint } from "@/lib/afterPaint";

/** What was asked for and the queue has yet to say; null when the queue says it all. */
export const askedShuffle = makeExternalStore<boolean | null>(null);

let latest = 0;

/** Shows shuffle [on] at once, and runs [reorder] once that is painted. */
export const askShuffle = async (on: boolean, reorder: () => Promise<void>): Promise<void> => {
  const asked = ++latest;
  askedShuffle.set(on);
  try {
    await afterPaint();
    await reorder();
  } finally {
    if (asked === latest) askedShuffle.set(null);
  }
};
