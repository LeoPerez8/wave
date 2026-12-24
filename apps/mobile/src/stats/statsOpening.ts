import { CELL, grid, twoLineRowHeight } from "@/catalog/grid";

/**
 * What Stats mounts in its first frame (#2691): the sections that start on screen, and of Top
 * songs only the rows that do. Heights are at font scale 1, rows apart, so larger text errs
 * short: a section too many mounts, never one too few.
 */

/** A section's title with the room around it: over the first section, over the others. */
const FIRST_TITLE = CELL + 26 + CELL * 1.5;
const TITLE = CELL * 5 + 26 + CELL * 1.5;
/** A Recap's tile. */
const RECAPS = CELL * 18;
/** The period tabs: the drawn track, a cell over and under it. */
const TABS = CELL * 6;
/** A section whose height isn't worked out (no plays, Top genres). */
const SHORT = grid.row * 3;

interface StatsShown {
  /** The room under the header. */
  readonly viewport: number;
  readonly fontScale: number;
  readonly recaps: boolean;
  /** Each ranking's length; undefined until it is read. */
  readonly songs: number | undefined;
  readonly albums: number | undefined;
  readonly artists: number | undefined;
  readonly genres: number | undefined;
}

export const statsOpening = ({
  viewport,
  fontScale,
  recaps,
  songs,
  albums,
  artists,
  genres,
}: StatsShown): {
  /** Each section's height, in the order Stats draws them, the absent ones left out. */
  readonly estimates: readonly number[];
  /** How many of Top songs' rows start on screen. */
  readonly songRows: number;
} => {
  const row = twoLineRowHeight(fontScale);
  const above = (recaps ? FIRST_TITLE + RECAPS : 0) + TABS;
  const estimates = [
    ...(recaps ? [FIRST_TITLE + RECAPS] : []),
    TABS,
    ...(songs === undefined ? [] : [songs === 0 ? SHORT : TITLE + songs * row]),
    ...[albums, artists].flatMap((count) => (count ? [TITLE + count * row] : [])),
    ...(genres ? [SHORT] : []),
  ];
  return { estimates, songRows: Math.max(1, Math.ceil((viewport - above - TITLE) / row)) };
};
