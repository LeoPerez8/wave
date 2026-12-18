/** The key every row of no item takes: no selection key is empty-prefixed like it. */
const NO_ITEM = "\u0000";

/**
 * Drag-select's rows (`useDragSelect`) for a list whose rows map to the items its selection
 * keys, through [of]: an album page's tracks under their disc heads, a playlist's entries above
 * its suggestions. A row of no item (a disc head, a heading) can't be checked, so a drag passes
 * over it (Core's `dragSelectTo`); neither can an item [canCheck] refuses.
 */
export function dragRowsThrough<T, U>(
  of: (row: T) => U | null,
  keyOf: (item: U) => string,
  canCheck?: (item: U) => boolean,
): { readonly keyOf: (row: T) => string; readonly canCheck: (row: T) => boolean } {
  return {
    keyOf: (row) => {
      const item = of(row);
      return item === null ? NO_ITEM : keyOf(item);
    },
    canCheck: (row) => {
      const item = of(row);
      return item !== null && (canCheck === undefined || canCheck(item));
    },
  };
}
