import { CELL, twoLineRowHeight } from "../catalog/grid.ts";

/** The sections Stats' first frame may mount (`app/library/stats/index.tsx`). */
export type StatsSectionKind =
  | "recaps"
  | "periods"
  | "total"
  | "nothing"
  | "cards"
  | "mostPlayed"
  | "genres"
  | "hours"
  | "discovery";

/** How many rows Most played shows; its page has the rest. */
export const MOST_PLAYED_ROWS = 5;

const TITLE3_LINE = 26;
const OPEN_ABOVE = CELL * 5;
const SECTION_GAP = CELL * 1.5;
const RECAP_TILE = CELL * 18;
const BAR_CHART_HEIGHT = 112;

const titleLine = (fontScale: number): number => TITLE3_LINE * Math.max(1, fontScale);
/** A TitledSection that opens a page: its top room, title line and gap under it. */
const openHeading = (fontScale: number): number => OPEN_ABOVE + titleLine(fontScale) + SECTION_GAP;
/** A TitledSection that doesn't open a page. */
const closedHeading = (fontScale: number, first = false): number =>
  (first ? CELL : OPEN_ABOVE) + titleLine(fontScale) + SECTION_GAP;

/**
 * A short, lower-bound height of one Stats section, so the first frame mounts
 * only the sections that start on screen. Estimates err short (sections can be
 * taller, never shorter), and grow with the text size. See `TitledSection`,
 * `StatsTotal`, `StatsPageCards`, `MostPlayed`, `GenrePodium`,
 * `StatsChartSections` and `RecapEntry` for the layout they mirror.
 */
export const statsSectionEstimate = (kind: StatsSectionKind, fontScale: number): number => {
  const fs = Math.max(1, fontScale);
  switch (kind) {
    case "recaps":
      return closedHeading(fs, true) + Math.ceil((RECAP_TILE * fs) / CELL) * CELL;
    case "periods":
      // The wrapper's top cell, PeriodTabs' padding and SegmentedControl's track.
      return CELL * 2 + CELL * 2 + CELL * 4;
    case "total":
      // StatFacts' two lines and margin, then the time-listened chart section.
      return CELL * 2 + 46 * fs + openHeading(fs) + BAR_CHART_HEIGHT + CELL / 2 + 16 * fs;
    case "nothing":
      return CELL * 10;
    case "cards": {
      // Cards' top margin and PageCard's minimum height (ROOM in StatsPageCards).
      const text = 2 * 20 + 20 + 18;
      const rest = CELL * 6 + CELL * 5;
      return CELL * 5 + text * fs + rest;
    }
    case "mostPlayed":
      // Heading, the gap and tabs, then five rows' reserved height.
      return (
        openHeading(fs) + CELL * 2 + CELL * 4 + CELL * 2 + MOST_PLAYED_ROWS * twoLineRowHeight(fs)
      );
    case "genres": {
      // Heading and the podium's tallest bar plus its label row.
      const floor = 2 + CELL + 28 * fs + CELL;
      return openHeading(fs) + floor + 160 + CELL * 6;
    }
    case "hours":
      // Heading and a lower bound of the hours map's room.
      return openHeading(fs) + 56 * fs + 160;
    case "discovery":
      // Heading and NewMusic's text, bar and legend.
      return openHeading(fs) + 40 * fs + 52;
  }
};

export interface StatsScreenLayout {
  /** One lower-bound height for each section, in screen order. */
  readonly estimates: readonly number[];
  /** Top songs rows that start inside the viewport in the first frame. */
  readonly topSongRows: number;
}

/**
 * How Stats' first frame mounts its sections and Top songs rows: each section
 * gets its own lower-bound height at [fontScale], and Top songs counts the
 * rows that start before [viewport]'s bottom edge. A section below the first
 * frame mounts, with its rows' usual staging, after it is painted.
 */
export const statsScreenLayout = (
  kinds: readonly StatsSectionKind[],
  fontScale: number,
  viewport: number,
  topSongs: number,
): StatsScreenLayout => {
  const estimates = kinds.map((kind) => statsSectionEstimate(kind, fontScale));
  const at = kinds.indexOf("mostPlayed");
  if (at < 0 || topSongs <= 0) return { estimates, topSongRows: 0 };
  const fs = Math.max(1, fontScale);
  const above = estimates.slice(0, at).reduce((sum, height) => sum + height, 0);
  const rowsTop = above + openHeading(fs) + CELL * 2 + CELL * 4 + CELL * 2;
  const rowHeight = twoLineRowHeight(fs);
  const starts = rowHeight > 0 ? Math.ceil((viewport - rowsTop) / rowHeight) : 0;
  const topSongRows = Math.max(0, Math.min(Math.min(topSongs, MOST_PLAYED_ROWS), starts));
  return { estimates, topSongRows };
};
