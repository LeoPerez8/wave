/**
 * Wave's line-icon sizes and strokes, in dp (apps/mobile/DESIGN.md, Foundation contracts ›
 * Icons). One role per kind of glyph, so a button, a menu entry or a settings row draws its
 * glyph the same wherever it sits. Transport's filled glyphs and decorative or brand art keep
 * their own explicit sizes. Every interactive target stays at least 48 dp, whatever its glyph.
 */
export const ICON = {
  /** An icon button's glyph, and every glyph standing in a button's place. */
  button: { size: 24, stroke: 1.5 },
  /** A play card's glyph in a menu (Play, Play Next, Add to Queue), over its label. */
  choice: { size: 24, stroke: 1.75 },
  /** A menu entry's glyph, a little taller than its Body label. */
  menu: { size: 22, stroke: 1.75 },
  /** A Library category's leading mark. */
  libraryEntry: { size: 22, stroke: 1.65 },
  /** A Settings row's leading page glyph. */
  settings: { size: 20, stroke: 1.75 },
  /**
   * A glyph a size down, beside a line of text or in a row's trailing cell: a toast's glyph,
   * Up Next's remove and drag handle, Now Playing's Related chevron and its empty slot's plus.
   */
  small: { size: 20, stroke: 1.5 },
  /** A glyph leading a Caption line: a Look card's state, and the published badge on its mini screen. */
  caption: { size: 12, stroke: 2 },
} as const;

export type IconRole = keyof typeof ICON;
