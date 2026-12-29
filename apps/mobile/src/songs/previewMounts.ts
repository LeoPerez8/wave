import { listMounts } from "@wave/core";

/**
 * How many of a song preview's [count] rows mount per frame: [firstRows]
 * start on screen in the first frame (when given), then the rest grow by
 * [perFrame] until about [screen] rows are there, as `listMounts` does for
 * screens. Without [firstRows], the preview keeps its usual staging.
 */
export const previewMounts = (
  count: number,
  perFrame: number,
  screen: number,
  firstRows?: number,
): number[] => {
  if (firstRows === undefined) return listMounts({ count, perFrame, screen });
  const first = Math.min(count, Math.max(0, firstRows));
  if (first >= count) return [count];
  const rest = listMounts({
    count: count - first,
    perFrame,
    screen: Math.max(0, screen - first),
  });
  return [first, ...rest.map((mounted) => first + mounted)];
};
