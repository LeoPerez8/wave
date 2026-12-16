import { COVER_GESTURES_SETTING, readCoverGestures, storedCoverGestures } from "@wave/core";

import { persistedSetting } from "@/lib/persistedSetting";

/**
 * Cover gestures (Settings › Touch and motion › Touch), off unless turned on: Now Playing's
 * cover takes a tap (play or pause), a double-tap (Favorite) and a hold (the song's menu), and
 * Now Playing's play/pause gives up its hold. Synced with the Wave account.
 */
const coverGestures = persistedSetting<boolean>({
  key: COVER_GESTURES_SETTING,
  synced: true,
  read: readCoverGestures,
  write: storedCoverGestures,
});

export const setCoverGestures = coverGestures.set;

/** Whether the cover gestures are on; re-renders Now Playing when it changes. */
export const useCoverGestures = coverGestures.useValue;
