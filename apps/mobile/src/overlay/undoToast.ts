import type { ReactNode } from "react";

import { currentLocalisation } from "@/localisation/localisation";
import { showError } from "@/overlay/alert";

import { currentToast, showToast } from "./toast";

/**
 * Shows [text], what was just taken away, with Undo at its end: a tap runs [undo], once, while
 * the toast shows. Resolves as `showToast` does, once it's gone or another took its place.
 */
export const showUndoToast = (
  text: string,
  undo: () => void,
  icon: ReactNode = null,
): Promise<void> =>
  showToast(text, { label: currentLocalisation().strings.playbackText.undo, run: undo }, icon);

/**
 * Shows [text] with an Undo that runs [undo], whose failure shows [failed]. [settle] runs once
 * Undo is over: done, or its toast gone, which then resolves true.
 */
export const offerUndo = async (
  text: string,
  undo: () => Promise<unknown>,
  failed: string,
  settle: () => unknown = () => {},
): Promise<boolean> => {
  let undone = false;
  await showUndoToast(text, () => {
    undone = true;
    void undo()
      .catch((error: unknown) => void showError(failed, error))
      .finally(settle);
  });
  if (undone) return false;
  await settle();
  return true;
};

/**
 * Runs [show], a late toast's, now, or once no toast offers another action's Undo, which it would
 * take away. [own] is the toast it may replace.
 */
export const afterOtherUndo = (show: () => void, own?: number): void => {
  const toast = currentToast.get();
  if (toast === null || toast.action === null || toast.leaving || toast.id === own) {
    show();
    return;
  }
  const stop = currentToast.subscribe(() => {
    if (currentToast.get()?.id === toast.id) return;
    stop();
    // Once whoever changed the toast is done with it.
    queueMicrotask(() => afterOtherUndo(show, own));
  });
};
