import {
  madeForYouName,
  restoreTakenOut,
  takenOutSongs,
  takeOutSong,
  type SmartRulesId,
  type TakeOutPlace,
} from "@wave/core";

import { currentLocalisation } from "@/localisation/localisation";
import { showToast } from "@/overlay/toast";
import { showUndoToast } from "@/overlay/undoToast";

import { takenOutSettings } from "./takenOut";

/** Brings the songs [keys] back into the smart playlist [id]: Undo, Restore. */
export const restoreToSmartPlaylist = (id: SmartRulesId, keys: readonly string[]): void => {
  const setting = takenOutSettings[id];
  setting.set(restoreTakenOut(setting.get(), keys));
};

/**
 * Brings every song taken out of [id] back: the list's Empty List. Entries an earlier Wave stored
 * by id name no song and stay as they came (Core's `takenOutSongs`).
 */
export const emptyTakenOut = (id: SmartRulesId): void => {
  const list = takenOutSettings[id].get();
  restoreToSmartPlaylist(
    id,
    takenOutSongs(list).map((song) => song.key),
  );
};

/**
 * Takes the song [place] names out of its smart playlist only, by the recording key its page
 * already holds (Core's `takeOutKeyOf`): a swipe's Remove or the song menu's Remove from This
 * Playlist, then says so with Undo ("Removed from Forgotten favorites"). Reads nothing. Resolves
 * false when it stays in: its list is full (a toast says so).
 */
export const takeOutOfSmartPlaylist = async ({
  id,
  recordingKey: key,
}: TakeOutPlace): Promise<boolean> => {
  const { strings } = currentLocalisation();
  const setting = takenOutSettings[id];
  const name = madeForYouName(id, strings);
  const next = takeOutSong(setting.get(), key, Date.now());
  if (next === null) {
    void showToast(strings.madeForYou.takenOut.full(name));
    return false;
  }
  setting.set(next);
  void showUndoToast(strings.madeForYou.takenOut.toast(name), () =>
    restoreToSmartPlaylist(id, [key]),
  );
  return true;
};
