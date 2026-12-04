/**
 * The disabled tone (apps/mobile/DESIGN.md, Foundation contracts › Disabled tone): how an
 * unavailable row or control is drawn, instead of an opacity per control. Its words take the
 * secondary tone, which still reads (4.5:1); its glyphs and other non-text marks take the
 * tertiary, which still shows (3:1). Whether it can be acted on, and what screen readers hear,
 * stay with the control: this is only how it looks. Pictures can't take a tone, so a cover
 * fades by `DISABLED_COVER_OPACITY`.
 */
import type { ThemeColors } from "./theme.ts";

/** What part of a row or control is being drawn disabled. */
export type DisabledPart = "text" | "glyph";

const TONES = { text: "secondary", glyph: "tertiary" } as const satisfies Record<
  DisabledPart,
  keyof ThemeColors
>;

/** The theme token an unavailable row's or control's [part] is drawn in. */
export const disabledTone = <Part extends DisabledPart>(part: Part): (typeof TONES)[Part] =>
  TONES[part];

/** How strong an unavailable row's cover or picture is drawn. */
export const DISABLED_COVER_OPACITY = 0.45;
