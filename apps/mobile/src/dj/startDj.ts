/** The queue start shared by DJ's Play and Home's remembered-selection card, and Jam's Play. */
import type { DjSettings, DjTile, MagicTasteMember } from "@wave/core";

import { djRemembered } from "@/dj/djRemembered";
import { appRuntime } from "@/library/runtime";
import { startJamMagicQueue } from "@/playback/jamMagicQueue";
import { startDjMagicQueue } from "@/playback/MagicQueue";

export const startDj = async (
  tiles: readonly DjTile[],
  settings: DjSettings,
  signal: AbortSignal,
  { remember = true }: { remember?: boolean } = {},
) => {
  const outcome = await appRuntime.runPromise(startDjMagicQueue(tiles, settings, signal), {
    signal,
  });
  if (remember && outcome === "started") djRemembered.set({ tiles, settings });
  return outcome;
};

/** Starts a Jam of [members] (DJ Jam's Play) with DJ's Adjust [settings], unless DJ closes first. */
export const startJam = (
  members: readonly MagicTasteMember[],
  settings: DjSettings,
  signal: AbortSignal,
) => appRuntime.runPromise(startJamMagicQueue(members, settings, signal), { signal });
