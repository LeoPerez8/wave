import { MOTION_MS } from "@wave/core";

import { motionDuration } from "@/motion/motionDuration";
import { WaveNative } from "@/native/waveNative";

import type { ThemeReveal } from "./themeReveal";

/** React commits what [change] set by then, whether it runs from a tap or after an answer. */
const COMMITTED_MS = 16;

/** A tap is answered within 50 ms: a copy of the old colours slower than this isn't waited for. */
const HELD_WITHIN_MS = 45;

/** The change whose old frame is still being copied. */
let waiting: (() => void) | null = null;
let playing: ReturnType<typeof setTimeout> | undefined;

/** Runs the change still waiting for its old frame, before anything reads or changes the colours. */
export const settleReveal = (): void => waiting?.();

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
 * animations on, the new colours are simply there. The change waits only for the old frame to be
 * copied, off the main thread, and never past HELD_WITHIN_MS; without that frame it's plain.
 */
export const revealing = (reveal: ThemeReveal | null, change: () => void): void => {
  settleReveal();
  const held =
    reveal !== null && motionDuration(MOTION_MS.tabSwitch) > 0 ? hold(reveal) : undefined;
  if (held === undefined) return change();
  clearTimeout(playing);
  const run = (): void => {
    if (waiting !== run) return;
    waiting = null;
    clearTimeout(late);
    change();
  };
  waiting = run;
  const late = setTimeout(run, HELD_WITHIN_MS);
  held.then((covered) => {
    run();
    if (covered)
      playing = setTimeout(() => void WaveNative.playThemeReveal?.().catch(() => {}), COMMITTED_MS);
  }, run);
};
