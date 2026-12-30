/** A press location in window dp, consumed by the next applied theme change. */
export type ThemeRevealOrigin = { readonly x: number; readonly y: number; readonly at: number };

let origin: ThemeRevealOrigin | null = null;

export const rememberThemeRevealOrigin = (x: number, y: number, at = Date.now()): void => {
  origin = Number.isFinite(x) && Number.isFinite(y) ? { x, y, at } : null;
};

/** Takes a fresh press origin once; missing or stale geometry uses the static theme update. */
export const takeThemeRevealOrigin = (now = Date.now()): { x: number; y: number } | null => {
  const pressed = origin;
  origin = null;
  return pressed !== null && now - pressed.at >= 0 && now - pressed.at < 1_000
    ? { x: pressed.x, y: pressed.y }
    : null;
};

/** Distance needed for a circular reveal from [x, y] to cover the whole [width, height]. */
export const themeRevealRadius = (x: number, y: number, width: number, height: number): number =>
  Math.ceil(
    Math.max(
      Math.hypot(x, y),
      Math.hypot(width - x, y),
      Math.hypot(x, height - y),
      Math.hypot(width - x, height - y),
    ),
  );

/** Reduced motion and missing source geometry leave the already-applied theme static. */
export const shouldRevealTheme = (pressed: { x: number; y: number } | null, durationMs: number) =>
  pressed !== null && Number.isFinite(durationMs) && durationMs > 0;
