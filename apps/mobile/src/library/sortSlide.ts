import type { OverlayRect } from "@wave/core";

/** Where the Sort card's highlight is, inside the card's list, and how much of it shows. */
export interface HighlightBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly opacity: number;
}

/** A choice of the card, in the list's own space: a pill, or a whole [row] marked by a check. */
export interface SortTarget {
  readonly rect: OverlayRect;
  readonly row: boolean;
}

/** How far outside the list a finger still chooses. */
const REACH = 24;
/** The highlight's size where it goes out, over a row's check. */
const CHECK = 32;
/** Rows count more than sides: a finger beside a pill is still on that pill's row. */
const ACROSS_ROWS = 3;

/** The choice a finger at [x], [y] is on: the nearest one, or -1 well outside the list. */
export const sortTargetAt = (
  x: number,
  y: number,
  targets: readonly SortTarget[],
  list: { readonly width: number; readonly height: number },
): number => {
  "worklet";
  if (x < -REACH || y < -REACH || x > list.width + REACH || y > list.height + REACH) return -1;
  let nearest = -1;
  let least = Infinity;
  targets.forEach(({ rect }, index) => {
    const aside = Math.max(rect.left - x, x - rect.right, 0);
    const away = Math.max(rect.top - y, y - rect.bottom, 0) * ACROSS_ROWS + aside;
    if (away < least) {
      least = away;
      nearest = index;
    }
  });
  return nearest;
};

/** The highlight's place on [target]. A row has a check of its own, so it goes out there. */
export const highlightOn = (target: SortTarget | undefined): HighlightBox => {
  "worklet";
  if (target === undefined) return { x: 0, y: 0, width: CHECK, height: CHECK, opacity: 0 };
  const { left, top, right, bottom } = target.rect;
  return target.row
    ? { x: right - CHECK, y: (top + bottom - CHECK) / 2, width: CHECK, height: CHECK, opacity: 0 }
    : { x: left, y: top, width: right - left, height: bottom - top, opacity: 1 };
};

/** The highlight [progress] of the way from one place to the next. */
export const highlightBetween = (
  from: HighlightBox,
  to: HighlightBox,
  progress: number,
): HighlightBox => {
  "worklet";
  const at = (start: number, end: number) => start + (end - start) * progress;
  return {
    x: at(from.x, to.x),
    y: at(from.y, to.y),
    width: at(from.width, to.width),
    height: at(from.height, to.height),
    opacity: at(from.opacity, to.opacity),
  };
};
