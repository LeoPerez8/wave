import { CELL, grid } from "./grid.ts";

/** Title 1's line, the count and length's, and Play and Shuffle's. */
const LINES = 34 + 24 + CELL * 6;

/**
 * The least a playlist's head with songs takes on a screen [width] wide (`PlaylistHead`): its cover,
 * a one-line title over its count and length, Play and Shuffle, and the gaps between them.
 */
export const leastPlaylistHead = (width: number): number =>
  width - grid.margin * 2 + CELL * 2 + LINES + CELL / 2 + CELL * 2 + CELL;
