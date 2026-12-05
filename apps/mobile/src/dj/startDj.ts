/** The queue start shared by DJ's Play and Home's remembered-selection card. */
import type { DjSettings, DjTile } from "@wave/core";

import { djRemembered } from "@/dj/djRemembered";
import { appRuntime } from "@/library/runtime";
import { startDjMagicQueue } from "@/playback/MagicQueue";

export const startDj = async (
  tiles: readonly DjTile[],
  settings: DjSettings,
  signal: AbortSignal,
) => {
  const outcome = await appRuntime.runPromise(startDjMagicQueue(tiles, settings, signal), {
    signal,
  });
  if (outcome === "started") djRemembered.set({ tiles, settings });
  return outcome;
};
