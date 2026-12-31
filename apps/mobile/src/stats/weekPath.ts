import type { OverlayRect } from "@wave/core";

import { mix } from "@/motion/flightPath";
import { sceneStep } from "@/motion/sceneStep";

import { CURVE_HEIGHT } from "./curveGeometry";

/** A bar's width as it stands under its point of the curve, just before it fades. */
const THIN = 4;

/** Where the [index]th day's bar is: from Home's row to under its [point] of the chart at [chart]. */
export const weekBarAt = (
  progress: number,
  index: number,
  from: OverlayRect,
  point: { readonly x: number; readonly y: number },
  chart: { readonly left: number; readonly top: number },
) => {
  "worklet";
  const at = sceneStep(progress, 0.05 + 0.02 * index, 0.4 + 0.02 * index);
  const wide = from.right - from.left;
  const width = mix(wide, Math.min(wide, THIN), sceneStep(progress, 0.4, 0.65));
  const top = mix(from.top, chart.top + point.y, at);
  return {
    left: mix((from.left + from.right) / 2, chart.left + point.x, at) - width / 2,
    top,
    width,
    height: mix(from.bottom, chart.top + CURVE_HEIGHT, at) - top,
    opacity: 1 - sceneStep(progress, 0.56, 0.8),
  };
};

/** The line draws from the first day to the last, over [width], once most tops are in place. */
export const weekLineAt = (progress: number, width: number): number => {
  "worklet";
  return width * sceneStep(progress, 0.4, 0.86);
};
