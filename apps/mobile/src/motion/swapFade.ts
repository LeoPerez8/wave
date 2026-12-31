import { MOTION_MS } from "@wave/core";

import { motionDuration } from "./motionDuration";
import { swapSteps, type SwapSteps } from "./swapSteps.ts";

/**
 * How new content takes the place of the old one:
 * - `handsOver`: see-through content of another shape (words, a glyph). The old one is almost gone
 *   as the new one comes, so they are never read one over the other.
 * - `covers`: content that hides the old one, which holds whole under it: the same words in another
 *   ink, or a glyph that fills the last one's outline.
 * - `uncovers`: the other way round. The old one fades off the new one, there from the start.
 */
export type SwapBlend = "handsOver" | "covers" | "uncovers";

/** The part of the swap by which the old content is gone, and the part at which the new one comes. */
export const GONE_BY = 0.45;
export const COMES_AT = 0.35;
/** The size a popping glyph grows from. */
const POP_FROM = 0.86;

const share = (value: number) => Math.min(1, Math.max(0, value));

/** How much shows of what a swap leaves, [at] of it when it began, [part] of the way in. */
export const leavingOpacity = (blend: SwapBlend, at: number, part: number): number =>
  blend === "covers" ? at : at * share(1 - part / (blend === "handsOver" ? GONE_BY : 1));

/** How much shows of the new content, [part] of the way in. */
export const arrivingOpacity = (blend: SwapBlend, part: number): number =>
  blend === "uncovers"
    ? 1
    : blend === "covers"
      ? share(part)
      : share((part - COMES_AT) / (1 - COMES_AT));

/** How long a swap takes on this phone now. */
export const swapDuration = (): number => motionDuration(MOTION_MS.tabSwitch);

const fade = (steps: SwapSteps) => swapSteps(steps, swapDuration());

/**
 * The fades are entrances: a view mounted with one is at its first step in the very commit that
 * mounts it, runs without React, and holds no shared value or animated style.
 */
export const leavingFade = (blend: SwapBlend, at: number) =>
  blend === "covers"
    ? undefined
    : blend === "uncovers"
      ? fade({ 0: { opacity: at }, 100: { opacity: 0 } })
      : fade({ 0: { opacity: at }, [GONE_BY * 100]: { opacity: 0 }, 100: { opacity: 0 } });

export const arrivingFade = (blend: SwapBlend, pop = false) => {
  if (blend === "uncovers") return undefined;
  if (blend === "covers") return fade({ 0: { opacity: 0 }, 100: { opacity: 1 } });
  const hidden = { opacity: 0, ...(pop && { transform: [{ scale: POP_FROM }] }) };
  const shown = { opacity: 1, ...(pop && { transform: [{ scale: 1 }] }) };
  return fade({ 0: hidden, [COMES_AT * 100]: hidden, 100: shown });
};
