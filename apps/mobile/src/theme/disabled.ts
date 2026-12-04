import type { disabledTone } from "@wave/core";

/**
 * The class for an unavailable row's or control's words: Core's `disabledTone("text")`, written
 * out whole so the class is compiled (a class built at runtime never is). Glyphs take
 * `useThemeColor(disabledTone("glyph"))`; pictures fade by Core's `DISABLED_COVER_OPACITY`.
 */
export const DISABLED_TEXT = "text-secondary" satisfies `text-${ReturnType<
  typeof disabledTone<"text">
>}`;

/** The class for an unavailable control's drawn marks (a slider's fill and thumb): Core's `disabledTone("glyph")`. */
export const DISABLED_MARK =
  "bg-tertiary" satisfies `bg-${ReturnType<typeof disabledTone<"glyph">>}`;
