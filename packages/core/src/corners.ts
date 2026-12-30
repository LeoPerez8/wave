/**
 * Wave's corner radii, in dp (apps/mobile/DESIGN.md, Shapes › Radius contract). One role per
 * shape, so a cover, a card or a badge is rounded the same wherever it's drawn. They are not
 * permission to round content containers: rows and fields stay square (`none`).
 */
export const RADIUS = {
  /** Flat fields and row containers. */
  none: 0,
  /** The explicit E badge and a playlist row's mosaic. */
  badge: 3,
  /** Row covers (48 dp in lists, 40 dp in menus). */
  row: 4,
  /** Tile covers and DJ's square tiles; also the smallest large cover's corner. */
  tile: 6,
  /** The play-action choices inside a menu. */
  choice: 12,
  /** Recap's one corner, tiles and share images included. */
  recap: 16,
  /** Dialog and menu cards, the spine's plate, and a toast of more than one line. */
  overlay: 24,
} as const;

/** The side of the tile whose 6 dp corner a large cover's corner is scaled from. */
const REFERENCE_TILE = 136;

/**
 * The corner of a large cover (an album, playlist or YT Music page's head, Now Playing's
 * artwork, Recognize's result) whose side is [side] dp: the reference tile's 6 dp corner
 * scaled with the side, so it reads like a tile's as it grows, and never below a tile's.
 */
export const largeCoverRadius = (side: number): number =>
  Math.max(RADIUS.tile, (side * RADIUS.tile) / REFERENCE_TILE);

/**
 * The `full` role: the radius that rounds a [width] by [height] box into a circle or a pill
 * (half its smaller side). Artist circles, pills and round buttons.
 */
export const fullRadius = (width: number, height: number = width): number =>
  Math.min(width, height) / 2;

/** A square set inside a rounded shape, in dp. */
export type InsetSquare = {
  /** Corner radius of the outer shape. */
  outerRadius: number;
  /** Gap between the square and the outer shape's side edge. */
  insetX: number;
  /** Gap between the square and the outer shape's top and bottom edges. */
  insetY: number;
  /** Side of the square. */
  size: number;
};

/**
 * Corner radius that makes a square's corners concentric with the rounded
 * shape around it: the outer radius minus the inset, so both curves share a
 * centre. With uneven insets the farther edge sets it, which keeps the
 * square's corner from crowding the outer curve. Never below square corners,
 * never rounder than a circle.
 */
export const concentricRadius = ({ outerRadius, insetX, insetY, size }: InsetSquare): number =>
  Math.min(size / 2, Math.max(0, outerRadius - Math.max(insetX, insetY)));
