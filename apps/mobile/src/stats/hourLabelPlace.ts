import type { OverlayRect } from "@wave/core";

/** Room between the label and the square under the finger, in dp, over it and under it. */
const OVER = 14;
/** Under it the label also stands clear of the finger itself. */
const UNDER = 40;

/** The square of a map [columns] by [rows], down each column, that a finger at [x], [y] is on. */
export const slidSquare = (
  x: number,
  y: number,
  width: number,
  height: number,
  columns: number,
  rows: number,
): number => {
  "worklet";
  const along = (at: number, size: number, count: number) =>
    Math.max(0, Math.min(count - 1, Math.floor((at / Math.max(size, 1)) * count)));
  return along(x, width, columns) * rows + along(y, height, rows);
};

/**
 * Where a label of [size] stands for [square], inside [room]: over it and centred, pushed in at the
 * sides, and under the finger where there is no room over it.
 */
export const hourLabelPlace = (
  square: OverlayRect,
  size: { readonly width: number; readonly height: number },
  room: OverlayRect,
): { readonly left: number; readonly top: number } => {
  const middle = (square.left + square.right) / 2;
  const over = square.top - OVER - size.height;
  return {
    left: Math.max(room.left, Math.min(room.right - size.width, middle - size.width / 2)),
    top: over >= room.top ? over : square.bottom + UNDER,
  };
};
