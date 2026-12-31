/** Search's field completing an artist's name (#3339): which artist, and what is left to type. */
import { foldAccentsAndCase, UNKNOWN_ARTIST } from "./library.ts";

/** Hebrew and Arabic letters, whose rest wouldn't stand to the right of what's typed. */
const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

/**
 * What is left of [name] after [typed], case and accents aside; null when it doesn't start that way
 * or nothing is left.
 */
export const restOfName = (typed: string, name: string): string | null => {
  const whole = name.normalize("NFC");
  const start = typed.normalize("NFC");
  if (start.trim() === "" || whole.length <= start.length || RIGHT_TO_LEFT.test(whole)) return null;
  const same = foldAccentsAndCase(whole.slice(0, start.length)) === foldAccentsAndCase(start);
  return same ? whole.slice(start.length) : null;
};

/**
 * The artist [typed] most likely begins: of those found, the one with the most songs. None once a
 * whole name is typed, though a longer one starts the same way.
 */
export const likeliestArtist = (
  typed: string,
  found: readonly { readonly name: string; readonly trackCount: number }[],
): string | null => {
  const words = foldAccentsAndCase(typed);
  let best: (typeof found)[number] | null = null;
  for (const artist of found) {
    if (foldAccentsAndCase(artist.name) === words) return null;
    if (artist.name === UNKNOWN_ARTIST || restOfName(typed, artist.name) === null) continue;
    if (best === null || artist.trackCount > best.trackCount) best = artist;
  }
  return best === null ? null : best.name.normalize("NFC");
};
