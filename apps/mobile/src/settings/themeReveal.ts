/** A press location in window dp, consumed by the next applied theme change. */
type ThemeRevealOrigin = { readonly x: number; readonly y: number; readonly at: number };

let origin: ThemeRevealOrigin | null = null;

export const rememberThemeRevealOrigin = (x: number, y: number, at = Date.now()): void => {
  origin = Number.isFinite(x) && Number.isFinite(y) ? { x, y, at } : null;
};

/** `onTouchStart` of whatever changes the theme: the change spreads from the finger. */
export const rememberThemeTouch = (event: {
  readonly nativeEvent: { readonly pageX: number; readonly pageY: number };
}): void => rememberThemeRevealOrigin(event.nativeEvent.pageX, event.nativeEvent.pageY);

/** Takes a fresh press origin once; missing or stale geometry uses the static theme update. */
export const takeThemeRevealOrigin = (now = Date.now()): { x: number; y: number } | null => {
  const pressed = origin;
  origin = null;
  return pressed !== null && now - pressed.at >= 0 && now - pressed.at < 1_000
    ? { x: pressed.x, y: pressed.y }
    : null;
};

/** A Look's card in the window, in dp, with its corner radius. */
export interface RevealCard {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly radius: number;
}

/** Reads where a Look's card is now; undefined when it's gone, or something covers its page. */
export type RevealCardPlace = () => RevealCard | undefined;

type Point = { readonly x: number; readonly y: number };

/** How a change of theme shows: out of a Look's card, back into it, or spreading from a point. */
export type ThemeReveal =
  | { readonly kind: "card"; readonly card: RevealCard; readonly opening: boolean }
  | { readonly kind: "point"; readonly at: Point };

/** The touch just made, once, as what a theme change spreads from. */
export const touchReveal = (): ThemeReveal | null => {
  const at = takeThemeRevealOrigin();
  return at === null ? null : { kind: "point", at };
};

/** Where a Look being previewed came from: its card, or the touch that asked for it. */
export interface LookOrigin {
  readonly card: RevealCardPlace | undefined;
  readonly touch: Point | null;
}

/**
 * How a Look comes ([opening]) or goes. A card whose middle is in the [window] is what it grows
 * from and goes back to. Without one it spreads from the finger, or from where it came.
 */
export const lookReveal = (
  opening: boolean,
  { card, touch: from }: LookOrigin,
  touch: Point | null,
  window: { readonly width: number; readonly height: number },
): ThemeReveal | null => {
  const place = card?.();
  if (place !== undefined) {
    const x = (place.left + place.right) / 2;
    const y = (place.top + place.bottom) / 2;
    if (x > 0 && x < window.width && y > 0 && y < window.height)
      return { kind: "card", card: place, opening };
  }
  const at = touch ?? from;
  return at === null ? null : { kind: "point", at };
};
