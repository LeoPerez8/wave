/**
 * How the splash's exit finds the mini player to land on, and learns the colours of the screen
 * under it ([ground]) and of the pill: a `nativeID` that `OpeningPill.kt` reads. Undefined for a
 * colour it couldn't draw; the splash then fades.
 */
export const openingPillId = (ground: string, surface: string): string | undefined =>
  HEX.test(ground) && HEX.test(surface) ? `opening-pill:${ground}:${surface}` : undefined;

const HEX = /^#[0-9a-f]{6}$/i;
