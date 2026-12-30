import { CELL } from "@/catalog/grid";

/** The scrubber's touch box around its bar, in the layout; the bar is in the middle. */
export const TOUCH_HEIGHT = CELL * 6;
/** Radius of the playhead's dot at rest. */
export const DOT_RADIUS = CELL * 0.75;
/** The air inside that box over what it draws. */
export const SCRUBBER_AIR = TOUCH_HEIGHT / 2 - DOT_RADIUS;
