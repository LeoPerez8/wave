import { useSyncExternalStore } from "react";

import { makeExternalStore } from "@wave/client/externalStore";

import { CELL } from "@/catalog/grid";

/** Height of the Look preview bar (#1839): the mini player's at font scale 1, so the two read as one stack. */
export const PREVIEW_BAR_HEIGHT = CELL * 7;

/** Whether the Look preview bar floats over the screens now (src/settings/LookPreviewBar.tsx). */
export const previewBarUp = makeExternalStore(false);

/**
 * The room the Look preview bar takes above what's under it while it shows (its height and a
 * cell's gap), or 0. Lists pad by it through `useChromeInset`; Settings pages, Now Playing and
 * DJ, which pad for no floating chrome, read it here. Kept apart from `chrome.tsx` so those
 * screens don't import the chrome's playback and route reads.
 */
export const usePreviewBarRoom = (): number =>
  useSyncExternalStore(previewBarUp.subscribe, previewBarUp.get) ? PREVIEW_BAR_HEIGHT + CELL : 0;
