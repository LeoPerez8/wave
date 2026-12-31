/** How far a row steps aside, in dp. */
const STEP = 90;
/**
 * The rows are gone in the first quarter of the flight: Android's fade takes the list away in
 * 150 ms, so a slower step would never be seen.
 */
const GONE_BY = 0.25;

/** A row above (-1) or below (1) the one flying, when its flight is at [progress]. */
export const partedRow = (progress: number, side: -1 | 1) => {
  "worklet";
  const left = 1 - Math.max(0, Math.min(1, progress / GONE_BY));
  const away = 1 - left ** 3;
  return { opacity: 1 - away, transform: [{ translateY: side * STEP * away }] };
};
