import {
  createThemeColourBook,
  THEME_COLOUR_NAMES,
  type RecapColour,
  type ThemeColors,
} from "@wave/core";
import { useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import { useCSSVariable } from "uniwind";

/**
 * A colour token of global.css (`--color-<name>`): the theme's and a Recap's
 * fixed colours.
 */
export type ThemeColor = keyof ThemeColors | `recap-${RecapColour}` | "on-recap";

/**
 * Every token's colour as the root last read it from Uniwind (Core's `createThemeColourBook`,
 * #1617). A component reading one follows this book through `useSyncExternalStore`, whose
 * subscription is a passive effect: React keeps it while a frozen screen is hidden and doesn't
 * make it again when the screen shows. Each component followed Uniwind itself before, in a layout
 * effect that a return to Home re-ran in every song row, cover and swipe backdrop.
 */
const book = createThemeColourBook(THEME_COLOUR_NAMES);
const listeners = new Set<() => void>();
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
/** The revision the readers last heard of. */
let told = 0;

/**
 * The root's: follows Uniwind's theme and variables once for every `useThemeColor`. Call it at
 * the top of the root layout, before anything reads a colour. It publishes as it renders, so
 * everything it renders after reads the same theme, and tells the readers in its commit.
 */
export function useThemeColorSource(): void {
  "use no memo";
  const values = useCSSVariable(book.variables as string[]);
  book.publish(values);
  useLayoutEffect(() => {
    if (book.revision === told) return;
    told = book.revision;
    for (const listener of listeners) listener();
  }, [values]);
}

// Keep a mounted reader's snapshot stable even if other readers evict its tuple.
const colourReader = () => {
  let previous: readonly string[] | undefined;
  return (tokens: ThemeColor | readonly ThemeColor[]) => {
    if (typeof tokens === "string") return book.colour(tokens);
    if (
      previous?.length !== tokens.length ||
      tokens.some((token, i) => book.colour(token) !== previous![i])
    ) {
      previous = book.colours(tokens);
    }
    return previous as string[];
  };
};

/**
 * Reads a colour token from global.css for native props that can't take a
 * className (navigation options, icon colours, status bar). Updates when the
 * system theme or the theme chosen in Settings changes.
 */
export function useThemeColor(name: ThemeColor): string;
export function useThemeColor<const T extends readonly ThemeColor[]>(
  names: T,
): { -readonly [K in keyof T]: string };
export function useThemeColor(name: ThemeColor | readonly ThemeColor[]): string | string[] {
  // Read inside the snapshot so a mounted reader follows the live book (#1786).
  // Unrelated tokens keep their scalar or tuple identity across a theme change.
  "use no memo";
  const read = useMemo(() => colourReader(), []);
  return useSyncExternalStore(subscribe, () => read(name));
}
