import { RADIUS, type OverlayRect } from "@wave/core";

import { CELL, grid } from "@/catalog/grid";
import { mix } from "@/motion/flightPath";
import { sceneStep } from "@/motion/sceneStep";

/** When the grown bar splits, and how long the last piece may start after the first. */
const SPLITS = 0.5;
const LAST_AFTER = 0.24;
const NEXT_AFTER = 0.024;

/** Where a ranked row's cover starts: after the margin, its number and the gap. */
export const COVER_LEFT = grid.margin + grid.rankCell + CELL * 1.5;

/** The rows a decade's bar becomes: how many, and the box they fill from the first one's top. */
export interface DecadeRows {
  readonly count: number;
  readonly top: number;
  readonly row: number;
}

/**
 * The rows in sight of a list of [songs] rows [row] high whose first starts at [top], between
 * [ceiling] (the header) and [floor]: scrolled, those the page shows now. Never more than its
 * songs, and never none.
 */
export const decadeRows = (
  songs: number,
  row: number,
  top: number,
  ceiling: number,
  floor: number,
): DecadeRows => {
  const first = Math.min(songs - 1, Math.max(0, Math.ceil((ceiling - top) / row)));
  const start = top + first * row;
  const count = Math.max(1, Math.min(songs - first, Math.ceil((floor - start) / row)));
  return { count, top: start, row };
};

/** The bar on its way to a column of covers, whole until it splits. */
export const decadeColumnAt = (
  progress: number,
  bar: OverlayRect,
  { count, top, row }: DecadeRows,
  radius: number,
) => {
  "worklet";
  const at = sceneStep(progress, 0.02, SPLITS);
  return {
    left: mix(bar.left, COVER_LEFT, at),
    top: mix(bar.top, top, at),
    width: mix(bar.right - bar.left, grid.rowCover, at),
    height: mix(bar.bottom - bar.top, count * row, at),
    borderTopLeftRadius: mix(radius, 0, at),
    borderTopRightRadius: mix(radius, 0, at),
    opacity: progress < SPLITS ? 1 : 0,
  };
};

/** Piece [index] of the column: it closes to its cover's square, then gives way to the cover. */
export const decadePieceAt = (progress: number, index: number, { count, top, row }: DecadeRows) => {
  "worklet";
  const after = index * Math.min(NEXT_AFTER, LAST_AFTER / Math.max(1, count - 1));
  const at = sceneStep(progress, SPLITS + after, SPLITS + 0.16 + after);
  return {
    top: top + index * row + mix(0, (row - grid.rowCover) / 2, at),
    height: mix(row, grid.rowCover, at),
    borderRadius: mix(0, RADIUS.row, at),
    opacity: progress < SPLITS ? 0 : 1 - sceneStep(progress, SPLITS + 0.12 + after, 0.76 + after),
  };
};
