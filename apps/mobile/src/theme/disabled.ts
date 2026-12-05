import type { disabledTone } from "@wave/core";

/** The class for an unavailable control's drawn marks (a slider's fill and thumb): Core's `disabledTone("glyph")`. */
export const DISABLED_MARK =
  "bg-tertiary" satisfies `bg-${ReturnType<typeof disabledTone<"glyph">>}`;
