import { ICON, MOTION_MS } from "@wave/core";
import IconSearch from "@tabler/icons-react-native/IconSearch";
import { createRef, type ComponentRef } from "react";
import type { View } from "react-native";

import { CELL } from "@/catalog/grid";
import { returnFlight, startFlight } from "@/motion/flight";
import { useThemeColor } from "@/theme/useThemeColor";

/** The flight of the Search button's glyph into Search's field. */
export const SEARCH_GLYPH = "searchGlyph";

/** The glyph on the tab bar's Search button, while the bar has one. */
export const searchButtonGlyph = createRef<ComponentRef<typeof View>>();

/** The share of the flight the glyph takes; the field's underline and words follow it. */
const GLYPH_WINDOW = [0, 0.75] as const;

/** The search glyph as the field draws it. */
export function FieldGlyph() {
  const secondary = useThemeColor("secondary");
  return <IconSearch size={ICON.button.size} color={secondary} strokeWidth={ICON.button.stroke} />;
}

/** Search was tapped: its glyph leaves the button for the field. */
export const sendSearchGlyph = (): void =>
  startFlight(SEARCH_GLYPH, {
    ms: MOTION_MS.searchGlyph,
    parts: {
      glyph: {
        draw: { node: () => <FieldGlyph /> },
        from: { at: () => searchButtonGlyph.current },
        window: GLYPH_WINDOW,
        lift: CELL * 6,
      },
    },
  });

/** Another tab was tapped from Search: the glyph goes back to its button. */
export const recallSearchGlyph = (): void => void returnFlight(SEARCH_GLYPH);
