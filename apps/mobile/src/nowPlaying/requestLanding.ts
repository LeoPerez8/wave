import type { OverlayRect } from "@wave/core";

/** The Queue's list as it stands, in dp; [top] and [bottom] are its visible edges in the window. */
export interface QueuePlaces {
  readonly top: number;
  readonly bottom: number;
  readonly scroll: number;
  /** Where Up Next's first heading sits in the list, and each heading's height. */
  readonly start: number;
  readonly bar: number;
  readonly rowHeight: number;
  /** The songs lined up by hand above a second heading; null with one heading. */
  readonly added: number | null;
  /** The Magic Queue line under the last heading. */
  readonly status: number;
}

/**
 * Where an accepted request goes from [from], its row: its place [index] in Up Next, or out over
 * the list's edge when that is out of sight. Null when its row wasn't wholly in the list.
 */
export const requestLanding = (
  from: OverlayRect,
  index: number,
  { top, bottom, scroll, start, bar, rowHeight, added, status }: QueuePlaces,
): { readonly to: OverlayRect; readonly inSight: boolean } | null => {
  // A layout's rounding may put an edge a hair outside.
  if (from.top < top - 1 || from.bottom > bottom + 1) return null;
  const underLast = added === null || index >= added;
  const place =
    top -
    scroll +
    start +
    bar +
    (added !== null && underLast ? bar : 0) +
    (underLast ? status : 0) +
    index * rowHeight;
  const inSight = place >= top + bar - 1 && place + rowHeight <= bottom + 1;
  const at = inSight ? place : place < top + bar ? top : bottom - rowHeight;
  return { to: { left: from.left, right: from.right, top: at, bottom: at + rowHeight }, inSight };
};
