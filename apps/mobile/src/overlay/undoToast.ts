import type { ReactNode } from "react";

import { currentLocalisation } from "@/localisation/localisation";

import { showToast } from "./toast";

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
