import { Text } from "@/components/Text";

import { CELL } from "./grid";

/** Spine letters grow with the system font size up to this, then thin out instead. */
export const SPINE_MAX_FONT_SCALE = 1.3;
/** A place's width, for a drawn year or month at that size: it reaches past the letters' column on both sides. */
export const SPINE_PLACE_WIDTH = CELL * 5;

/** A place's letter, year or month, as the spine draws it. */
export function SpineWord({ active, children }: { active: boolean; children: string }) {
  return (
    <Text
      variant="spine"
      tone={active ? "accent" : "secondary"}
      maxFontSizeMultiplier={SPINE_MAX_FONT_SCALE}
      className="text-center"
    >
      {children}
    </Text>
  );
}
