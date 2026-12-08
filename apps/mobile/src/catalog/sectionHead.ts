import { CELL } from "./grid.ts";

/** Room above a section head: 40dp between sections. */
const LEAD_IN = CELL * 5;

/** Room between a title head and its group: 12dp. */
const HEAD_GAP = CELL * 1.5;

/** Room between a label head and its group: 8dp. */
const LABEL_GAP = CELL;

/** global.css's catalog and Title 3 line heights, in dp. */
const CATALOG_LINE = CELL * 2;
const TITLE3_LINE = 26;

/** A label head's height: its 40dp lead-in, catalog line and 8dp gap to its group. */
export const SECTION_HEAD = LEAD_IN + CATALOG_LINE + LABEL_GAP;

/**
 * A title head's height at [fontScale] (#1957): its 40dp lead-in, Title 3 line (grown with the
 * font, so a fixed-size list slot holds it) and 12dp gap to its group.
 */
export const titleHeadHeight = (fontScale: number): number =>
  LEAD_IN + Math.ceil(TITLE3_LINE * Math.max(1, fontScale)) + HEAD_GAP;

/** The least touch target, in dp. */
const TARGET = CELL * 6;

/** Slop under an action's label, so its target ends just below the line it shares. */
const ACTION_SLOP_BELOW = CELL / 4;

/**
 * Hit slop for a text action set on a head's line with no height of its own (DJ's Clear): its
 * label's [line] in dp, grown by [fontScale] as the label grows, plus the slop makes 48dp, most of
 * it above, where the head's lead-in is empty.
 */
export const headActionSlop = (
  line: number,
  fontScale: number,
): { top: number; bottom: number } => ({
  top: Math.max(0, TARGET - ACTION_SLOP_BELOW - Math.floor(line * fontScale)),
  bottom: ACTION_SLOP_BELOW,
});
