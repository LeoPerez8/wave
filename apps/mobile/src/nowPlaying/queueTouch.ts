import { grid } from "@/catalog/grid";

/**
 * The row drawn [y] down a list scrolled to [scroll]; null past its end, and on the heading at
 * place [bar], [barHeight] tall, which stays at the top over the rows that scroll under it.
 */
export const queueRowAt = <Row>(
  rows: readonly Row[],
  heightOf: (row: Row) => number,
  { scroll, bar, barHeight }: { scroll: number; bar: number; barHeight: number },
  y: number,
): Row | null => {
  let top = -scroll;
  for (const [place, row] of rows.entries()) {
    if (place === bar && y >= Math.max(top, 0) && y < Math.max(top, 0) + barHeight) return null;
    top += heightOf(row);
    if (y < top) return row;
  }
  return null;
};

/** What of an Up Next row [width] wide is [x] across it: its X and its handle end it. */
export const queueRowPart = (x: number, width: number): "row" | "remove" | "handle" =>
  x < width - grid.upNextTrailing ? "row" : x < width - grid.upNextCell ? "remove" : "handle";
