/**
 * The theme's colours as one source publishes them, for every component that reads a colour
 * token (#1617). Before, each such component followed the theme with a subscription of its own,
 * made again in a layout effect each time a frozen screen showed again and dropped each time it
 * hid, so a return to Home redid it in every song row, cover and swipe backdrop. The book is
 * followed once, by the source, and a component reads it without a layout effect.
 */
import { DEFAULT_THEME, RECAP_COLOURS } from "./theme.ts";

/** Every colour token a component can read: the scheme's, each Recap colour's and the Recap ink. */
export const THEME_COLOUR_NAMES: readonly string[] = [
  ...Object.keys(DEFAULT_THEME.light),
  ...Object.keys(RECAP_COLOURS).map((name) => `recap-${name}`),
  "on-recap",
];

/** What a token reads before any source publishes, or when its value isn't a colour string. */
const NO_COLOUR = "transparent";

export interface ThemeColourBook {
  /** The CSS variables the source reads, `--color-<name>`, in [names]' order. */
  readonly variables: readonly string[];
  /** Moves whenever a published colour changes, for the source to notify its readers. */
  readonly revision: number;
  /** Takes the source's values for [variables], in order. Whether any colour changed. */
  publish(values: readonly unknown[]): boolean;
  /** One token's resolved value, including the transparent fallback. */
  colour(name: string): string;
  /** Reuses the last 64 combinations until a requested colour changes. */
  colours(names: readonly string[]): readonly string[];
}

/** A book of [names]' colours, all transparent until a source publishes. */
export const createThemeColourBook = (names: readonly string[]): ThemeColourBook => {
  const variables = names.map((name) => `--color-${name}`);
  const place = new Map(names.map((name, index) => [name, index]));
  let shown: readonly string[] = names.map(() => NO_COLOUR);
  let revision = 0;
  const colour = (name: string): string => {
    const index = place.get(name);
    return index === undefined ? NO_COLOUR : shown[index]!;
  };
  const answers = new Map<string, { names: readonly string[]; values: readonly string[] }>();
  return {
    variables,
    colour,
    get revision() {
      return revision;
    },
    publish(values) {
      const next = names.map((_, index) => {
        const value = values[index];
        return typeof value === "string" ? value : NO_COLOUR;
      });
      if (next.every((value, index) => value === shown[index])) return false;
      shown = next;
      revision++;
      for (const [key, answer] of answers) {
        if (answer.names.some((name, i) => colour(name) !== answer.values[i])) answers.delete(key);
      }
      return true;
    },
    colours(asked) {
      const key = asked.join("|");
      const kept = answers.get(key);
      if (kept !== undefined) return kept.values;
      const values = asked.map(colour);
      if (answers.size === 64) answers.delete(answers.keys().next().value!);
      answers.set(key, { names: [...asked], values });
      return values;
    },
  };
};
