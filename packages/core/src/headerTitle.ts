/**
 * A pushed screen's title in Back's row (docs/spec.md "Title in Back's row"): it opens at its
 * full size and shrinks to the compact title's as the page's main list scrolls.
 */

/** How far the list scrolls, in dp past where it opens, while the title shrinks. */
export const HEADER_TITLE_SHRINK_DISTANCE = 48;

/**
 * The title's scale: 1 while the list is at or above where it opens ([start], past a hidden
 * Find field), [smallest] once it has scrolled [HEADER_TITLE_SHRINK_DISTANCE] further, and in
 * between in proportion. Runs on the UI thread, with the scroll.
 */
export const headerTitleScale = ({
  scroll,
  start,
  smallest,
}: {
  readonly scroll: number;
  readonly start: number;
  readonly smallest: number;
}): number => {
  "worklet";
  const travelled = Math.min(Math.max((scroll - start) / HEADER_TITLE_SHRINK_DISTANCE, 0), 1);
  return 1 - travelled * (1 - smallest);
};
