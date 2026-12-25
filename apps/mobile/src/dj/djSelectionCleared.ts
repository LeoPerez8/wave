import type { DjTile } from "@wave/core";

import { currentLocalisation } from "@/localisation/localisation";
import { showUndoToast } from "@/overlay/undoToast";

import { djRemembered } from "./djRemembered";

/**
 * Says DJ's selection, [tiles], was cleared, with Undo: they're remembered again, which an open DJ
 * follows and a closed one reopens with. Undo does nothing once something was selected since.
 */
export const djSelectionCleared = (tiles: readonly DjTile[]): void => {
  if (tiles.length === 0) return;
  djRemembered.set({ ...djRemembered.get(), tiles: [] });
  let selectedSince = false;
  const stop = djRemembered.subscribe(() => {
    selectedSince ||= djRemembered.get().tiles.length > 0;
  });
  void showUndoToast(currentLocalisation().strings.dj.selectionCleared, () => {
    if (!selectedSince) djRemembered.set({ ...djRemembered.get(), tiles });
  }).then(stop);
};
