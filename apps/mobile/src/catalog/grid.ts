import type { LayoutChangeEvent } from "react-native";

/**
 * One cell module for the whole catalog: margins, rows, tiles and the A–Z
 * spine are all whole multiples of it, so calm comes from alignment rather
 * than from emptiness.
 */
export const CELL = 8;

/** Width and height of each of an Up Next row's end cells: remove, then the drag handle. */
const UP_NEXT_CELL = CELL * 6;

export const grid = {
  /** Width and height of each of an Up Next row's end cells (`nowPlaying/QueueView.tsx`). */
  upNextCell: UP_NEXT_CELL,
  /** Width of an Up Next row's two end cells together, which its stand-ins leave empty. */
  upNextTrailing: UP_NEXT_CELL * 2,
  /** Screen side margin. */
  margin: CELL * 3,
  /** Gap between album tiles. */
  gutter: CELL * 2,
  /** Height of a track or entry row at font scale 1 (`twoLineRowHeight` grows it). */
  row: CELL * 7,
  /** Side of a row's cover, artist circle or mosaic in a list of songs, albums, artists or playlists (#2674). */
  rowCover: CELL * 6,
  /** Side of a compact row's cover (Now Playing's Related, #2682). */
  compactCover: CELL * 5.5,
  /** Height of one of the Library tab's entry rows (Playlists … Followed artists), denser (#2367). */
  libraryEntry: CELL * 6,
  /** Height of a one-line track row: an album's track credited as the album (Core's `oneLine`). */
  lineRow: CELL * 6,
  /** Width of a numbered row's leading cell (track number, missing). */
  stateCell: CELL * 4,
  /** Width of a ranking's number before its cover (the artist page's Popular): two digits. */
  rankCell: CELL * 3,
  /** Width of the drawn A–Z spine. */
  spine: CELL * 3,
  /**
   * Gap between the spine and the screen edge, keeping it clear of the system
   * Back gesture zone (Android only lets an app exclude 200dp per edge).
   */
  spineInset: CELL * 3,
  /**
   * Width of the spine's touch target: the drawn spine plus a margin's worth
   * towards the list. Lists keep their rows clear of all of it, so a scroll
   * or a tap near a row's right edge never lands on the spine.
   */
  spineHit: CELL * 6,
  /** Height of one letter's place on the spine when there is room for all of them. */
  spineSlot: CELL * 2,
} as const;

/** The width a layout pass gave a view. */
/** Room over and under Search's lead song's cover, which its text's outer lines reach into (#2675). */
export const LEAD_INSET = 5;

/** Body text's line height at font scale 1: a section heading's, the mini player's lines. */
export const BODY_LINE = 22;
/**
 * The height at [fontScale] of a row with a title and a second line: every list's rows, their
 * drags and their stand-ins (#2637). It has room for two lines of body text, the mini player's
 * and Now Playing's track header's; a list's own are smaller (#2850). `grid.row` at scale 1; larger text grows it by
 * what the two lines grow, so the 12 dp around them stay.
 */
export const twoLineRowHeight = (fontScale: number): number =>
  grid.row + Math.ceil(BODY_LINE * 2 * (Math.max(1, fontScale) - 1));
/** A download's progress bar under a row's second line. */
const PROGRESS_BAR = 2;

/**
 * A song row's height at [fontScale]: a one-line row (Core's `oneLine`) is `grid.lineRow` while
 * its title, a download's or a missing file's line and the progress bar fit in it, and two-line
 * height (`twoLineRowHeight`) once larger text no longer does, so nothing under the title clips.
 */
export const songRowHeight = (oneLine: boolean, fontScale: number): number =>
  oneLine && BODY_LINE * 2 * Math.max(1, fontScale) + PROGRESS_BAR <= grid.lineRow
    ? grid.lineRow
    : twoLineRowHeight(fontScale);

/** A disc head's ⋯ button: a 48dp touch target, and the least height of the head's line. */
export const DISC_MENU = CELL * 6;

/**
 * A disc's head at [fontScale]: its title line (the ⋯ button's 48dp, taller once larger text
 * needs it, so the title never clips) 16dp under the disc before; the first disc's sits right
 * under the album's head.
 */
export const discHeadHeight = (index: number, fontScale: number): number =>
  (index === 0 ? 0 : CELL * 2) +
  Math.max(DISC_MENU, Math.ceil(BODY_LINE * Math.max(1, fontScale)) + CELL);

/** Where a song row's length leaves its own column: 1.3, which Android gives as 1.29999995. */
const LENGTH_UNDER_TITLE_SCALE = 1.29;
/**
 * Whether a song row's star and length end up on its second line, so larger text leaves the title
 * at least half of the row, being selected or not (#2741). Every row of a list agrees, so its
 * lengths stay aligned.
 */
export const lengthUnderTitle = (fontScale: number): boolean =>
  fontScale > LENGTH_UNDER_TITLE_SCALE;

/** Subheadline text's line height at font scale 1: a list row's title. */
export const SUBHEADLINE_LINE = 20;
/** Footnote text's line height at font scale 1: a list row's second line, a lyric result's matched line. */
export const FOOTNOTE_LINE = 18;

/**
 * A lyric result row's height at [fontScale]: a song row with its matched line under it (72dp),
 * growing as much as its title and two footnote lines grow, so nothing clips or overlaps (#2400).
 */
export const lyricRowHeight = (fontScale: number): number =>
  grid.row + CELL * 2 + Math.ceil((BODY_LINE + FOOTNOTE_LINE * 2) * (Math.max(1, fontScale) - 1));

/**
 * A compact song row's height at [fontScale] (Related's): 56dp while its title, its credit and a
 * download's bar fit, then as tall as they are, so nothing clips.
 */
export const compactRowHeight = (fontScale: number): number =>
  Math.max(
    grid.row,
    Math.ceil((SUBHEADLINE_LINE + FOOTNOTE_LINE) * fontScale + CELL / 2 + PROGRESS_BAR),
  );

export const widthOf = (event: LayoutChangeEvent): number => event.nativeEvent.layout.width;
