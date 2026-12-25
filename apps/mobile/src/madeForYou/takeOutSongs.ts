import type { SongRow } from "@wave/client";
import {
  madeForYouName,
  restoreTakenOut,
  takenOutSongs,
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

/** What [song] is taken out by: its recording key; null while it has none. */
const keyOf = async (song: SongRow): Promise<string | null> => {
  const keys = await appRuntime.runPromise(
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    LibraryStore.use((store) => store.recordingKeys([song.id])),
  );
  return keys.get(song.id) ?? null;
};

/** Brings the songs [keys] back into the smart playlist [id]: Undo, Restore. */
export const restoreToSmartPlaylist = (id: TakeOutId, keys: readonly string[]): void => {
  const setting = takenOutSettings[id];
  setting.set(restoreTakenOut(setting.get(), keys));
};

/**
 * Brings every song taken out of [id] back: the list's Empty List. Entries an earlier Wave stored
 * by id name no song and stay as they came (Core's `takenOutSongs`).
 */
export const emptyTakenOut = (id: TakeOutId): void => {
  const list = takenOutSettings[id].get();
  restoreToSmartPlaylist(
    id,
    takenOutSongs(list).map((song) => song.key),
  );
};

/**
 * Takes [song] out of the smart playlist [id] only, a swipe's Remove or the song menu's Remove from
 * This Playlist, then says so with Undo ("Removed from Forgotten favorites"). Resolves false when
 * it stays in: its list is full (a toast says so), or its key couldn't be read or it has none
 * (neither is offered then).
 */
export const takeOutOfSmartPlaylist = async (id: TakeOutId, song: SongRow): Promise<boolean> => {
  const { strings } = currentLocalisation();
  let key: string | null;
  try {
    key = await keyOf(song);
  } catch (error: unknown) {
    void showError(strings.playbackText.couldntLoadTheSong, error);
    return false;
  }
  if (key === null) return false;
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
