/**
 * Removing plays from Listening History and Undo (#2632), for the screens: the store writes it,
 * then every screen over plays reads again and the change goes to the Wave account.
 */
import { currentLocalisation } from "@/localisation/localisation";
import { appLog } from "@/log/appLog";
import { showError } from "@/overlay/alert";
import { offerUndo } from "@/overlay/undoToast";
import { playsEdited } from "@/playback/PlayHistory";

import { LibraryStore } from "./LibraryStore";
import { appRuntime } from "./runtime";

/** Early skips before and after a removal are compared in the app log (#2632): the count, no song. */
const logEdit = (what: "Removed" | "Brought back", { length }: readonly number[]): void =>
  appLog("info", "ListeningHistory", `${what} ${length} ${length === 1 ? "play" : "plays"}`);

/**
 * Removes the plays [ids] (their ids in Listening History) and returns those removed, which
 * `restorePlays` brings back.
 */
const removePlays = async (ids: readonly number[]): Promise<readonly number[]> => {
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  const result = await appRuntime.runPromise(LibraryStore.use((store) => store.removePlays(ids)));
  const removed = result.plays;
  if (removed.length > 0) {
    logEdit("Removed", removed);
    playsEdited({ removed: true, plays: removed, months: result.months });
  }
  return removed;
};

/** Undo: brings the removed plays [ids] back at their time, with everything they counted in. */
const restorePlays = async (ids: readonly number[]): Promise<void> => {
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  const months = await appRuntime.runPromise(LibraryStore.use((store) => store.restorePlays(ids)));
  logEdit("Brought back", ids);
  playsEdited({ removed: false, plays: ids, months });
};

/**
 * Removes the plays [ids] together, then says so on a toast whose one Undo brings them all back.
 * Resolves whether any left the history.
 */
export const removePlaysWithUndo = async (ids: readonly number[]): Promise<boolean> => {
  const text = () => currentLocalisation().strings.listeningHistory;
  try {
    const removed = await removePlays(ids);
    if (removed.length === 0) return false;
    void offerUndo(
      text().playsRemoved(removed.length),
      () => restorePlays(removed),
      text().couldntRestore(removed.length),
    );
    return true;
  } catch (error) {
    void showError(text().couldntRemove(ids.length), error);
    return false;
  }
};
