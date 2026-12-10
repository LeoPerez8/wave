/**
 * The ResizeObserver loop notice: a callback changed a size the browser had already reported in
 * the same frame, so it reports the rest next frame. React Native Web's `onLayout` and
 * LegendList's measured slots run on ResizeObserver, and a list whose slots settle as they're
 * measured (an artist page's About, #2043) raises it; nothing is lost, and the phone has no
 * ResizeObserver.
 */
const RESIZE_OBSERVER_LOOP =
  /^ResizeObserver loop (completed with undelivered notifications|limit exceeded)/;

/**
 * What the canvas frame shows as its failure for a window error or rejection [error]: the error
 * itself, or null for the browser's ResizeObserver loop notice, which is no failure.
 */
export const canvasFailure = (error: unknown): unknown =>
  typeof error === "string" && RESIZE_OBSERVER_LOOP.test(error) ? null : error;
