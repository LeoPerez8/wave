import type { OverlayRect } from "@wave/core";

/** An album's rows as its page shows them, in window dp. */
export interface AlbumRowPlaces {
  /** Where the first row starts, whatever the list is scrolled to. */
  readonly start: number;
  /** Each row's height, the disc heads' too, down to the song's own. */
  readonly heights: readonly number[];
  /** What shows of the list: under the header, over the mini player and the tab bar. */
  readonly top: number;
  readonly bottom: number;
  /** The title's sides in its row, and the height of its line. */
  readonly left: number;
  readonly right: number;
  readonly line: number;
  /** How far over the middle of the row the title sits: it shares a two-line row with its credit. */
  readonly raised: number;
}

/**
 * Where the playing song's title lands: on its row, the last of [heights], or at the edge it is
 * past, where it fades. A song the page hasn't listed ([heights] empty) counts as further down.
 */
export const albumSongPlace = ({
  start,
  heights,
  top,
  bottom,
  left,
  right,
  line,
  raised,
}: AlbumRowPlaces): { readonly at: OverlayRect; readonly opacity: 0 | 1 } => {
  const height = heights.at(-1) ?? 0;
  const under = start + heights.reduce((sum, each) => sum + each, 0);
  const listed = heights.length > 0;
  const middle = under - height / 2 - raised;
  const inSight = listed && middle - line / 2 >= top && middle + line / 2 <= bottom;
  const over = listed && middle - line / 2 < top;
  const at = inSight ? middle - line / 2 : over ? top - line : bottom;
  return { at: { left, right, top: at, bottom: at + line }, opacity: inSight ? 1 : 0 };
};
