/** What a title's long press opens, as far as its ⋯ needs to know (`TitleLongPress`). */
export interface TitleCard {
  /** What the card is for, e.g. "Choose how playlists show"; TalkBack names the ⋯ with it. */
  readonly label: string;
  readonly open: () => void;
  /**
   * False when the card opens from the long press alone, with no ⋯ on the line: Home's, whose
   * line holds the Settings gear instead (#1932).
   */
  readonly menuButton?: boolean | undefined;
}

/**
 * The ⋯ on a title line: there when the title has a long-press card that doesn't opt out of it,
 * opening that card (#1705).
 */
export const titleMenuButton = (
  titleLongPress: TitleCard | undefined,
): { readonly label: string; readonly open: () => void } | undefined =>
  titleLongPress === undefined || titleLongPress.menuButton === false
    ? undefined
    : { label: titleLongPress.label, open: () => titleLongPress.open() };

/** How many 48dp controls end a title line: its ⋯, then the screen's own [action]. */
export const titleLineControls = ({
  titleLongPress,
  action,
}: {
  titleLongPress: TitleCard | undefined;
  action: unknown;
}): number =>
  (titleMenuButton(titleLongPress) === undefined ? 0 : 1) + (action === undefined ? 0 : 1);

/** The side of a title line's controls: an `IconButton`'s target. */
export const TITLE_CONTROL = 48;

/**
 * How far a title line's last control reaches into the page margin, so its glyph ends on the
 * margin where the content under it ends: the target's room around its 24 dp icon, and the
 * 3 dp the ⋯'s dots stop short of their icon's edge.
 */
export const TITLE_CONTROL_OUTDENT = (TITLE_CONTROL - 24) / 2 + 3;

/** How far a title line's first control (Back) reaches into the page margin, so its glyph starts on it. */
export const TITLE_LEADING_OUTDENT = (TITLE_CONTROL - 24) / 2;

/**
 * How far past their bounds Home's title and its gear take touches (#3229), with the page's
 * [margin]. Both areas run from 8 dp below the status bar to the title line's end, 56 dp; the
 * title's reaches the screen's left edge and the gear's the right one.
 */
export const homeTitleSlop = (margin: number) => ({
  title: { top: 8, bottom: 16, left: margin, right: 16 },
  gear: { bottom: 8, left: 16, right: margin - TITLE_CONTROL_OUTDENT },
});

/**
 * How a large title's line places its controls on a title [lineHeight] tall: centred on the line,
 * which they overhang evenly instead of making taller, under the room the taller target used to
 * give the line. So the title stays where a 48 dp line put it, and the ⋯ sits level with it.
 */
export const largeTitleLine = ({
  controls,
  lineHeight,
}: {
  controls: number;
  lineHeight: number;
}): { readonly paddingTop: number; readonly controlMargin: number } => {
  const overhang = controls === 0 ? 0 : Math.max(0, TITLE_CONTROL - lineHeight);
  return { paddingTop: overhang, controlMargin: 0 - overhang / 2 };
};
