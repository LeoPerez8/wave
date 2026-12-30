import { concentricRadius, fullRadius } from "@wave/core";

import { CELL, grid } from "@/catalog/grid";

/** The mini player's cover, which Now Playing's grows out of (#3267). */
export const MINI_ART = CELL * 5;
/** Gap between the artwork and the pill's leading edge. */
export const MINI_ART_INSET = CELL * 1.5;
/** Artwork corners concentric with the pill's, worked out from its dimensions at font scale 1. */
export const ART_RADIUS = concentricRadius({
  outerRadius: fullRadius(grid.row),
  insetX: MINI_ART_INSET,
  insetY: (grid.row - MINI_ART) / 2,
  size: MINI_ART,
});
/** The mini player's Play and Pause glyph; Next's is an icon button's own. */
export const MINI_PLAY = CELL * 3;
/** Its buttons' side. */
export const MINI_BUTTON = CELL * 6;
/** The pill's end padding, after Next. */
export const MINI_END = CELL / 2;
