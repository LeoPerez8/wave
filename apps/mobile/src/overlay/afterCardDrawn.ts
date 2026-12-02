import { whenOverlayOpens } from "./overlay";

/**
 * Runs [work] in the task after the card [id]'s first visible frame: at once for an open card,
 * after the delay for one prepared during a hold (#1611), never for one a tap dropped (#1645).
 * Without an id (content outside a card) it waits only for the frame. Gives the function that
 * stops it.
 */
export const afterCardDrawn = (id: number | undefined, work: () => void): (() => void) => {
  let stopped = false;
  let frame: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const afterFrame = (): void => {
    if (stopped) return;
    frame = requestAnimationFrame(() => {
      timer = setTimeout(() => {
        if (!stopped) work();
      }, 0);
    });
  };
  const stopOpening =
    id === undefined ? (afterFrame(), () => {}) : whenOverlayOpens(id, afterFrame);
  return () => {
    stopped = true;
    stopOpening();
    if (frame !== undefined) cancelAnimationFrame(frame);
    if (timer !== undefined) clearTimeout(timer);
  };
};
