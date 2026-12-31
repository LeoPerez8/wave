import { MOTION_MS } from "@wave/core";

import { motionDuration } from "@/motion/motionDuration";
import { WaveNative } from "@/native/waveNative";

import type { ThemeReveal } from "./themeReveal";

/** React commits what [change] set by then, whether it runs from a tap or after an answer. */
const COMMITTED_MS = 16;

/** Holds the frame now on screen over the app; undefined on a build that can't. */
const hold = (reveal: ThemeReveal): Promise<boolean> | undefined => {
  // The native animator applies the system duration scale itself.
  if (reveal.kind === "point")
    return WaveNative.revealThemeAt?.(reveal.at.x, reveal.at.y, MOTION_MS.tabSwitch);
  const { left, top, right, bottom, radius } = reveal.card;
  return WaveNative.revealThemeFromCard?.(
    [left, top, right, bottom, radius],
    reveal.opening,
    MOTION_MS.lookOpening,
  );
};

/**
 * Runs [change], which recolours the app, and shows it as [reveal] says. With no reveal, or Remove
 * animations on, the new colours are simply there. The change never waits: the old frame is taken
 * on the main thread before React Native can mount the new one.
 */
export const revealing = (reveal: ThemeReveal | null, change: () => void): void => {
  const held =
    reveal !== null && motionDuration(MOTION_MS.tabSwitch) > 0 ? hold(reveal) : undefined;
  // A capture that fails leaves the new colours applied.
  held?.catch(() => {});
  try {
    change();
  } finally {
    if (held !== undefined)
      setTimeout(() => void WaveNative.playThemeReveal?.().catch(() => {}), COMMITTED_MS);
  }
};
