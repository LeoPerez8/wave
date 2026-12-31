import type { OverlayRect } from "@wave/core";

import { CELL, grid } from "@/catalog/grid";

/** A song row's lines as `SongRow` sets them (global.css), at font scale 1. */
const TITLE_LINE = 20;
const ARTIST_LINE = 18;
/** The downloaded mark before the second line, with its gap. */
export const LINE_MARK = 14 + CELL / 2;

/** The cover of a row whose top is at [top]. */
export const rowCoverRect = (left: number, top: number, rowHeight: number): OverlayRect => {
  const y = top + (rowHeight - grid.rowCover) / 2;
  return { left, top: y, right: left + grid.rowCover, bottom: y + grid.rowCover };
};

/** Its title's and artist's lines, between [left] and [right], centred on the row as a pair. */
export const rowLineRects = ({
  left,
  right,
  top,
  rowHeight,
  fontScale,
}: {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly rowHeight: number;
  readonly fontScale: number;
}): { readonly title: OverlayRect; readonly artist: OverlayRect } => {
  const title = TITLE_LINE * fontScale;
  const artist = ARTIST_LINE * fontScale;
  const from = top + (rowHeight - title - artist) / 2;
  return {
    title: { left, right, top: from, bottom: from + title },
    artist: { left, right, top: from + title, bottom: from + title + artist },
  };
};
