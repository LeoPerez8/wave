import type { SongRow } from "@wave/client";
import {
  madeForYouName,
  restoreTakenOut,
  takenOutKey,
  takeOutSong,
  type TakeOutId,
} from "@wave/core";

import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { currentLocalisation } from "@/localisation/localisation";
import { showError } from "@/overlay/alert";
import { showToast } from "@/overlay/toast";
import { showUndoToast } from "@/overlay/undoToast";

import { takenOutSettings } from "./takenOut";

/** What [song] is taken out by: its recording key, else its id here (Core's `takenOutKey`). */
const keyOf = async (song: SongRow): Promise<string> => {
  const keys = await appRuntime.runPromise(
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    LibraryStore.use((store) => store.recordingKeys([song.id])),
  );
  return takenOutKey(song.id, keys.get(song.id) ?? null);
};

/** Brings the songs [keys] back into the smart playlist [id]: Undo, Restore. */
export const restoreToSmartPlaylist = (id: TakeOutId, keys: readonly string[]): void => {
  const setting = takenOutSettings[id];
  setting.set(restoreTakenOut(setting.get(), keys));
};

/** Brings every song taken out of [id] back: the list's Empty List. */
export const emptyTakenOut = (id: TakeOutId): void => takenOutSettings[id].set([]);

/**
 * Takes [song] out of the smart playlist [id] only, a swipe's Remove or the song menu's Remove from
 * This Playlist, then says so with Undo ("Removed from Forgotten favorites"). Resolves false when
 * it stays in: its list is full (a toast says so) or its key couldn't be read.
 */
export const takeOutOfSmartPlaylist = async (id: TakeOutId, song: SongRow): Promise<boolean> => {
  const { strings } = currentLocalisation();
  let key: string;
  try {
    key = await keyOf(song);
  } catch (error: unknown) {
    void showError(strings.playbackText.couldntLoadTheSong, error);
    return false;
  }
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
