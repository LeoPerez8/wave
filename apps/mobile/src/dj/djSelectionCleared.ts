import type { DjTile } from "@wave/core";

import { currentLocalisation } from "@/localisation/localisation";
import { showUndoToast } from "@/overlay/undoToast";

import { djJamRemembered } from "./djJam";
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

/** Clear only visible picks. While summaries load, the grid can lack remembered people.
 * Mode changes preserve the picks array, but any later choice replaces it. */
export function jamSelectionCleared(visible: readonly string[]): void {
  if (!visible.length) return;
  const remembered = djJamRemembered.get();
  const kept = remembered.picked.filter((id) => !visible.includes(id));
  if (kept.length === remembered.picked.length) return;
  djJamRemembered.set({ ...remembered, picked: kept });
  void showUndoToast(currentLocalisation().strings.dj.selectionCleared, () => {
    const current = djJamRemembered.get();
    if (current.picked === kept) djJamRemembered.set({ ...current, picked: remembered.picked });
  });
}
