import { MOTION_MS, type OverlayRect } from "@wave/core";

/** What each row further from the held one waits, so the checks open one after another. */
const STEP_MS = MOTION_MS.tap / 4;
/** Past this many rows the wave is over: whatever is further opens with the last of them. */
const MAX_STEPS = 6;

/**
 * How long the check at [rect] waits as its list enters selection from the item at [origin]: the
 * held item's own opens at once and the others outwards, by how many items of its height they are
 * away. Leaving ([entering] false) closes them back towards it. With no item to spread from, every
 * check moves at once.
 */
export const spreadDelay = (
  origin: OverlayRect | undefined,
  rect: OverlayRect | undefined,
  entering: boolean,
): number => {
  if (origin === undefined || rect === undefined) return 0;
  const height = origin.bottom - origin.top;
  if (height <= 0) return 0;
  const away = Math.max(
    0,
    origin.top - rect.bottom,
    rect.top - origin.bottom,
    origin.left - rect.right,
    rect.left - origin.right,
  );
  const steps = Math.min(MAX_STEPS, Math.ceil(away / height));
  return (entering ? steps : MAX_STEPS - steps) * STEP_MS;
};

/** The item whose menu started the selection, where it sat then. */
let origin: OverlayRect | undefined;

/** Selection starts from the item at [rect]; undefined when no menu of an item started it. */
export const spreadSelectionFrom = (rect: OverlayRect | undefined): void => {
  origin = rect;
};

/** `spreadDelay` from the item the running selection started at. */
export const selectionDelay = (rect: OverlayRect | undefined, entering: boolean): number =>
  spreadDelay(origin, rect, entering);
