import { mix } from "./colour.ts";

/** A label under a bar chart, in a box wide enough for it, in dp from the chart's left edge. */
export interface ChartAxisLabel {
  readonly text: string;
  readonly left: number;
  readonly width: number;
  readonly align: "left" | "center" | "right";
}

/** A caption character's width at font scale 1, on the wide side, and the room between labels. */
const CHARACTER = 7.5;
const LABEL_GAP = 6;

/**
 * Where [labels] go under a chart of [bars] bars, [width] dp wide. With a label for every bar,
 * each sits under its own; with fewer, they spread from the chart's start to its end. Labels
 * that would touch at [fontScale] thin out evenly, the last one kept, so none is ever cut.
 */
export const chartAxis = (
  labels: readonly string[],
  bars: number,
  width: number,
  fontScale: number,
): readonly ChartAxisLabel[] => {
  const count = labels.length;
  if (count === 0 || bars === 0) return [];
  const perBar = count === bars;
  const pitch = perBar ? width / count : width / Math.max(1, count - 1);
  const longest = Math.max(...labels.map((label) => label.length));
  const needed = longest * CHARACTER * fontScale + LABEL_GAP;
  // Spread labels keep both ends, so they thin by a step that divides the way between them.
  const fits = (step: number) => pitch * step >= needed && (perBar || (count - 1) % step === 0);
  let step = 1;
  while (step < count - 1 && !fits(step)) step++;
  const box = Math.min(width, pitch * step);
  return labels.flatMap((text, index): ChartAxisLabel[] => {
    if ((count - 1 - index) % step !== 0) return [];
    const left = pitch * (perBar ? index + 0.5 : index) - box / 2;
    if (count === 1) return [{ text, left: 0, width, align: "center" }];
    if (left < -0.001) return [{ text, left: 0, width: box, align: "left" }];
    if (left + box > width + 0.001)
      return [{ text, left: width - box, width: box, align: "right" }];
    return [{ text, left, width: box, align: "center" }];
  });
};

/** How far from a thin bar a tap still opens it: half a 48 dp target. */
const TAP_REACH = 24;

/**
 * The bar a tap [x] dp from the chart's left edge opens, of bars that open something or not
 * ([opens]): the one under the finger, else the nearest within reach; null when none is.
 */
export const chartBarAt = (opens: readonly boolean[], width: number, x: number): number | null => {
  const column = width / opens.length;
  const under = Math.min(opens.length - 1, Math.max(0, Math.floor(x / column)));
  if (opens[under]) return under;
  let nearest: number | null = null;
  let reach = TAP_REACH;
  opens.forEach((open, index) => {
    const distance = Math.abs((index + 0.5) * column - x);
    if (open && distance <= reach) {
      nearest = index;
      reach = distance;
    }
  });
  return nearest;
};

/** A chart's shade: the theme's primary colour [accent] at [share] over the background, opaque. */
export const chartShade = (accent: string, background: string, share: number): string =>
  mix(accent, background, 1 - share);
