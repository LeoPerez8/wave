import { listMounts } from "@wave/core";
import { useEffect, useMemo } from "react";

import { twoLineRowHeight } from "../catalog/grid.ts";
import { useStagedCount } from "../lib/stagedCount.ts";

/**
 * How many rows a pushed screen's list is given in one frame (#1537). On the reference phone a
 * push's first frame took 353 ms, the screen's head and a whole screen of rows: Legend List
 * measures itself in a layout effect and renders every row within the window and its draw
 * distance before the first paint.
 */
export const STAGED_ROWS_PER_FRAME = 4;
/** Legend List's default draw distance below the window, in dp. */
const DRAW_DISTANCE = 250;

/** The rows a screen lets its list have while it opens (`useAlbumOpening`, `useFlightRows`). */
export interface OpeningRows {
  /** In the first frame. */
  readonly first: number;
  /** While it [holds]: the rows a screen has room for. */
  readonly most: number;
  readonly holds: boolean;
  /** Called once those are mounted. */
  readonly drawn?: (() => void) | undefined;
}

/** How many of [count] rows, each at least [heightOf] its place tall, fill [room] dp: one at least. */
export const rowsFilling = (
  room: number,
  count: number,
  heightOf: (index: number) => number,
): number => {
  let rows = Math.min(1, count);
  for (let filled = rows && heightOf(0); rows < count && filled < room; rows++)
    filled += heightOf(rows);
  return rows;
};

/** [opening]'s rows, a few a frame, and once it no longer holds them the rest in one. */
const openingMounts = ({ first, most, holds }: OpeningRows, count: number): number[] => {
  const shown = Math.min(count, most);
  const counts: number[] = [];
  for (let mounted = first; mounted < shown; mounted += STAGED_ROWS_PER_FRAME) counts.push(mounted);
  counts.push(shown);
  if (!holds && count > shown) counts.push(count);
  return counts;
};

/**
 * [data] as a pushed screen's list is given it (#1537): with [staged], four rows in the first
 * frame, under the screen's head, then four more a frame until the window and the draw distance
 * under it are full (at the row height [fontScale] gives), then the rest, which the list leaves
 * unmounted below the screen (Core's `listMounts`, as Up Next's rows mount). Rows are added below
 * those drawn, at their fixed heights, so nothing drawn moves; a list that grows keeps every row
 * it had. Unstaged, or once whole, it is [data] itself. With an [opening] the rows under the
 * screen wait until it lets them go (#3358).
 */
export const useStagedRows = <T>(
  data: readonly T[],
  staged: boolean,
  windowHeight: number,
  fontScale: number,
  opening?: OpeningRows,
): readonly T[] => {
  const count = data.length;
  const plan = useMemo(() => {
    if (!staged) return [count];
    if (opening !== undefined) return openingMounts(opening, count);
    return listMounts({
      count,
      perFrame: STAGED_ROWS_PER_FRAME,
      screen: Math.ceil((windowHeight + DRAW_DISTANCE) / twoLineRowHeight(fontScale)),
    });
  }, [staged, count, windowHeight, fontScale, opening]);
  const mounted = useStagedCount(plan);
  const drawn = opening?.drawn;
  const full = opening !== undefined && count > 0 && mounted >= Math.min(count, opening.most);
  useEffect(() => {
    if (full) drawn?.();
  }, [full, drawn]);
  return useMemo(() => (mounted >= count ? data : data.slice(0, mounted)), [data, mounted, count]);
};
