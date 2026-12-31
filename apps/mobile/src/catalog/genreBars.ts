import { familyBarParts, genreBarShare, largestGenre, type OverlayRect } from "@wave/core";

import { CELL, FOOTNOTE_LINE, SUBHEADLINE_LINE } from "./grid";

/** A row's bar, and its room: over the name, between the text and the bar, under the bar. */
export const BAR = {
  height: CELL / 2,
  top: CELL * 1.25,
  gap: CELL,
  bottom: CELL * 1.25,
} as const;
/** The thin bar of a genre under its open family. */
export const THIN = {
  height: 1,
  top: CELL * 1.5,
  gap: CELL * 1.25,
  bottom: CELL * 1.5,
} as const;
/** The space between the parts of a family's bar. */
export const PART_GAP = CELL / 4;
/** How far in from its family a genre under it starts. */
export const INDENT = CELL * 3;

/** The room of an open family's Play and Shuffle, in line with its genres, and the room after the last of them. */
export const FAMILY_PLAY = { paddingLeft: INDENT, height: CELL * 6.75, after: CELL * 1.5 } as const;

/** The name's line, in every list row's title type (#2850). */
const nameLine = (fontScale: number): number => SUBHEADLINE_LINE * Math.max(1, fontScale);

/** Height at [fontScale] of a row with a [line] under its name, or without: fixed, so it lays out by index. */
export const genreRowHeight = (fontScale: number, line: boolean): number =>
  BAR.top +
  nameLine(fontScale) +
  (line ? FOOTNOTE_LINE * Math.max(1, fontScale) : 0) +
  BAR.gap +
  BAR.height +
  BAR.bottom;

/** The same of a genre's row under its open family. */
export const familyGenreRowHeight = (fontScale: number): number =>
  THIN.top + nameLine(fontScale) + THIN.gap + THIN.height + THIN.bottom;

/** A family's row and what its bar shows. */
interface FamilyBar {
  /** The row in the window. Unfolding changes its height, not its top. */
  readonly row: OverlayRect;
  readonly genres: readonly { readonly trackCount: number }[];
  /** The bar's length as a share of the row. */
  readonly share: number;
  readonly fontScale: number;
}

/** Where the segments of the closed family's bar are, in the window, and their shades. */
export const familySegments = ({
  row,
  genres,
  share,
  fontScale,
}: FamilyBar): readonly { readonly rect: OverlayRect; readonly shade: number }[] => {
  const parts = familyBarParts(genres);
  const bottom = row.top + genreRowHeight(fontScale, true) - BAR.bottom;
  const songs = parts.reduce((sum, part) => sum + part.songs, 0);
  const room = (row.right - row.left) * share - PART_GAP * (parts.length - 1);
  let left = row.left;
  return parts.map((part) => {
    const right = left + Math.max(1, songs === 0 ? 0 : (room * part.songs) / songs);
    const rect = { left, top: bottom - BAR.height, right, bottom };
    left = right + PART_GAP;
    return { rect, shade: part.shade };
  });
};

/** Where the bars of the open family's first genres are, one for each segment. */
export const familyGenreBars = ({
  row,
  genres,
  fontScale,
}: Omit<FamilyBar, "share">): readonly OverlayRect[] => {
  const largest = largestGenre(genres);
  const first = row.top + genreRowHeight(fontScale, false) + FAMILY_PLAY.height;
  const height = familyGenreRowHeight(fontScale);
  const left = row.left + INDENT;
  return familyBarParts(genres).map((_, index) => {
    const bottom = first + (index + 1) * height - THIN.bottom;
    return {
      left,
      top: bottom - THIN.height,
      right: left + (row.right - left) * genreBarShare(genres[index]!.trackCount, largest),
      bottom,
    };
  });
};

/** The moments of a family's split, as shares of it: each segment leaves a little after the last. */
export const splitWindows = (index: number) => {
  const start = 0.1 + 0.07 * Math.min(index, 3);
  return {
    bar: [start, start + 0.68],
    row: [start + 0.3, start + 0.6],
  } as const satisfies Record<string, readonly [number, number]>;
};
/** The same for the family's Play and Shuffle. */
export const PLAY_WINDOW = [0.4, 0.75] as const;
