/** How far from a small cell a tap still opens it: half a 48 dp target. */
const TAP_REACH = 24;

/**
 * The cell a tap at [x], [y] dp opens in a grid [width] by [height] dp, whose cells run down
 * each column of [rows] ([opens], whether each opens something): the one under the finger, else
 * the nearest within reach; null when none is.
 */
export const chartCellAt = (
  opens: readonly boolean[],
  rows: number,
  width: number,
  height: number,
  x: number,
  y: number,
): number | null => {
  const columnWidth = width / Math.ceil(opens.length / rows);
  const rowHeight = height / rows;
  let nearest: number | null = null;
  let reach = TAP_REACH;
  for (const [index, open] of opens.entries()) {
    if (!open) continue;
    const left = Math.floor(index / rows) * columnWidth;
    const top = (index % rows) * rowHeight;
    const distance = Math.hypot(
      Math.max(left - x, 0, x - left - columnWidth),
      Math.max(top - y, 0, y - top - rowHeight),
    );
    if (distance < reach) {
      nearest = index;
      reach = distance;
    }
  }
  return nearest;
};
