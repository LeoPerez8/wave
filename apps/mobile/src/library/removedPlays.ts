/**
 * Removing plays from Listening History and Undo (#2632), for the screens: the store writes it,
 * then every screen over plays reads again and the change goes to the Wave account.
 */
import { currentLocalisation } from "@/localisation/localisation";
import { showError } from "@/overlay/alert";
import { showUndoToast } from "@/overlay/undoToast";
import { playsEdited } from "@/playback/PlayHistory";

import { LibraryStore } from "./LibraryStore";
import { appRuntime } from "./runtime";

/**
 * Removes the plays [ids] (their ids in Listening History) and returns those removed, which
 * `restorePlays` brings back.
 */
const removePlays = async (ids: readonly number[]): Promise<readonly number[]> => {
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  const removed = await appRuntime.runPromise(LibraryStore.use((store) => store.removePlays(ids)));
  if (removed.length > 0) playsEdited({ removed: true, plays: removed });
  return removed;
};

/** Undo: brings the removed plays [ids] back at their time, with everything they counted in. */
const restorePlays = async (ids: readonly number[]): Promise<void> => {
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  await appRuntime.runPromise(LibraryStore.use((store) => store.restorePlays(ids)));
  playsEdited({ removed: false, plays: ids });
};

/** Removes the plays [ids] together, then says so on a toast whose one Undo brings them all back. */
export const removePlaysWithUndo = async (ids: readonly number[]): Promise<void> => {
  const text = () => currentLocalisation().strings.listeningHistory;
  try {
    const removed = await removePlays(ids);
    if (removed.length === 0) return;
    void showUndoToast(
      text().playsRemoved(removed.length),
      () =>
        void restorePlays(removed).catch((error: unknown) =>
          showError(text().couldntRestore(removed.length), error),
        ),
    );
  } catch (error) {
    void showError(text().couldntRemove(ids.length), error);
  }
};
