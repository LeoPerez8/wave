/**
 * Drag-to-reorder in a list of rows (Up Next, playlist items, the arrangement
 * editors): where a dragged row would land if it were dropped now.
 *
 * Up Next runs these on the UI thread, inside Reanimated worklets, so a drag
 * keeps following the finger while JavaScript is busy: each starts with the
 * "worklet" directive (a plain string to Node and to every other caller).
 */

export interface ReorderDrag {
  /** The dragged row's index when the drag started. */
  readonly from: number;
  /** How far the row has moved through the list (finger travel plus any auto-scroll), in dp; negative is up. */
  readonly distance: number;
  /**
   * One height for every row, or each row's own in list order (rows that
   * grow with large text), in dp.
   */
  readonly rowHeight: number | readonly number[];
  /** Rows in the list. */
  readonly count: number;
}

/**
 * The index the dragged row would take: another row's place once the dragged
 * row's leading edge (its bottom going down, its top going up) passes that
 * row's middle.
 */
export const reorderTarget = ({ from, distance, rowHeight, count }: ReorderDrag): number => {
  "worklet";
  if (typeof rowHeight === "number") {
    return Math.max(0, Math.min(count - 1, from + Math.round(distance / rowHeight)));
  }
  let to = from;
  // How far the dragged row's leading edge must travel to reach the next row's middle.
  let passed = 0;
  if (distance > 0) {
    for (let index = from + 1; index < count; index++) {
      const height = rowHeight[index] ?? 0;
      if (distance < passed + height / 2) break;
      to = index;
      passed += height;
    }
  } else {
    for (let index = from - 1; index >= 0; index--) {
      const height = rowHeight[index] ?? 0;
      if (-distance <= passed + height / 2) break;
      to = index;
      passed += height;
    }
  }
  return to;
};

export interface ReorderRow {
  readonly index: number;
  /** Where the dragged row came from. */
  readonly from: number;
  /** Where the dragged row would land. */
  readonly to: number;
}

/**
 * How many places a row steps aside to make room for the dragged one: -1 (up),
 * 1 (down) or 0. The dragged row itself follows the finger, so it is 0.
 */
export const reorderShift = ({ index, from, to }: ReorderRow): number => {
  "worklet";
  if (from < to && index > from && index <= to) return -1;
  if (to < from && index >= to && index < from) return 1;
  return 0;
};

export interface ReorderEdge {
  /** The dragged row's top, from the list's top edge, in dp. */
  readonly top: number;
  readonly rowHeight: number;
  /** The list's visible height, in dp. */
  readonly viewport: number;
  /** How near the list's top or bottom edge the row starts scrolling it, in dp. */
  readonly edge: number;
  /** The speed with the row at or past an edge, in dp per second. */
  readonly maxSpeed: number;
}

/**
 * How fast a dragged row near the list's top or bottom edge scrolls it, in dp
 * per second (negative is up): faster the further into the edge it is, 0 away
 * from both edges.
 */
export const reorderScrollSpeed = ({
  top,
  rowHeight,
  viewport,
  edge,
  maxSpeed,
}: ReorderEdge): number => {
  "worklet";
  if (top < edge) return -maxSpeed * Math.min(1, (edge - top) / edge);
  const bottomGap = viewport - (top + rowHeight);
  if (bottomGap < edge) return maxSpeed * Math.min(1, (edge - bottomGap) / edge);
  return 0;
};

export interface ReorderGridDrag {
  /** The dragged tile's index when the drag started. */
  readonly from: number;
  /** How far the tile has moved across and down (finger travel plus any auto-scroll), in dp. */
  readonly dx: number;
  readonly dy: number;
  /** From one tile's left edge to the next one's, gutter included, in dp. */
  readonly cellWidth: number;
  /** From one row's top to the next one's, in dp. */
  readonly cellHeight: number;
  /** Tiles to a row, filled left to right then top down; 1 is a list. */
  readonly columns: number;
  /** Tiles in the grid. */
  readonly count: number;
}

/**
 * The index a dragged tile in a grid would take: another tile's place once
 * its centre passes that tile's middle, across and down, kept inside the grid.
 * With one column it is `reorderTarget`.
 */
export const reorderGridTarget = ({
  from,
  dx,
  dy,
  cellWidth,
  cellHeight,
  columns,
  count,
}: ReorderGridDrag): number => {
  "worklet";
  const rows = Math.ceil(count / columns);
  const column = Math.max(0, Math.min(columns - 1, (from % columns) + Math.round(dx / cellWidth)));
  const row = Math.max(
    0,
    Math.min(rows - 1, Math.floor(from / columns) + Math.round(dy / cellHeight)),
  );
  return Math.max(0, Math.min(count - 1, row * columns + column));
};

/**
 * How many cells a tile steps across (`x`) and down (`y`) to make room for
 * the dragged one: one place back or on, which wraps to the row above or
 * below at a row's end. The dragged tile itself follows the finger: no step.
 */
export const reorderGridShift = ({
  index,
  from,
  to,
  columns,
}: ReorderRow & { readonly columns: number }): { readonly x: number; readonly y: number } => {
  "worklet";
  const place = index + reorderShift({ index, from, to });
  return {
    x: (place % columns) - (index % columns),
    y: Math.floor(place / columns) - Math.floor(index / columns),
  };
};

/**
 * [to] kept in the group of the item dragged from [from], in a list whose first [boundary]
 * items are a group of their own (0: one group).
 */
export const withinDragGroup = (from: number, to: number, boundary: number): number => {
  "worklet";
  return from < boundary ? Math.min(to, boundary - 1) : Math.max(to, boundary);
};

/**
 * How far a dragged tile moves when it stops where its group ends (`withinDragGroup`): the
 * travel nearest to [dx], [dy] that keeps it over its group's cells. In a grid the two groups
 * can share a row, each keeping to its side of it. The list's outer edges stop nothing.
 */
export const dragInGroup = ({
  from,
  dx,
  dy,
  cellWidth,
  cellHeight,
  columns,
  count,
  boundary,
}: ReorderGridDrag & { readonly boundary: number }): {
  readonly dx: number;
  readonly dy: number;
} => {
  "worklet";
  if (boundary <= 0 || boundary >= count) return { dx, dy };
  const first = from < boundary;
  const column = from % columns;
  const row = Math.floor(from / columns);
  const y = row + dy / cellHeight;
  // The row the second group starts in, and how many of the first group's tiles share it.
  const edgeRow = Math.floor(boundary / columns);
  const shared = boundary % columns;
  // Over the rows its group has to itself.
  const ownRow = first ? edgeRow - 1 : shared === 0 ? edgeRow : edgeRow + 1;
  const ownY = first ? Math.min(y, ownRow) : Math.max(y, ownRow);
  const own = { dx, dy: ownY === y ? dy : (ownY - row) * cellHeight };
  if (shared === 0) return own;
  // Over those and its side of the shared row.
  const x = column + dx / cellWidth;
  const sideX = first ? Math.min(x, shared - 1) : Math.max(x, shared);
  const sideY = first ? Math.min(y, edgeRow) : Math.max(y, edgeRow);
  const side = {
    dx: sideX === x ? dx : (sideX - column) * cellWidth,
    dy: sideY === y ? dy : (sideY - row) * cellHeight,
  };
  const hasOwnRows = first ? edgeRow > 0 : count > (edgeRow + 1) * columns;
  if (!hasOwnRows) return side;
  return Math.abs(own.dy - dy) <= Math.hypot(side.dx - dx, side.dy - dy) ? own : side;
};
