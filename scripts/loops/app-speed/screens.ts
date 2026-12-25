// The app's screens, from the router's files, so a new one is in the map without a list to edit.

/** Under app/, what isn't a screen of its own: layouts, expo-router's hooks and dev pages. */
const NOT_A_SCREEN = /(?:^|\/)(?:_layout|\+[^/]*)$|^dev\//;

export type Screens = {
  /** Every screen once, by its route's pattern. */
  readonly all: readonly string[];
  /** The screen a log's route or pattern is, or null when this app has none like it. */
  readonly of: (route: string) => string | null;
};

/**
 * The screens in [files], paths under the app folder. A page the tabs' own stacks repeat
 * (/albums/artist/[id]) is the same screen as the Library's (/library/artist/[id]).
 */
export const screensOf = (files: readonly string[]): Screens => {
  const routes = files
    .map((file) => file.replaceAll("\\", "/").replace(/\.tsx?$/, ""))
    .filter((file) => !NOT_A_SCREEN.test(file))
    .map((file) => ({
      inTabs: file.startsWith("(tabs)/"),
      pattern: `/${file
        .split("/")
        .filter((part) => !/^\(.*\)$/.test(part) && part !== "index")
        .join("/")}`,
    }));
  const patterns = routes.map(({ pattern }) => pattern);
  const known = new Set(patterns);
  const inTabs = new Set(routes.flatMap((route) => (route.inTabs ? [route.pattern] : [])));
  const screen = (pattern: string): string => {
    const shared = pattern.replace(/^\/[^/]+(?=\/)/, "/library");
    return inTabs.has(pattern) && known.has(shared) ? shared : pattern;
  };
  // How much of a pattern isn't a fixed name; the rest of a path is the loosest.
  const loose = (pattern: string): number =>
    (pattern.match(/\[/g)?.length ?? 0) + (pattern.includes("[...") ? 100 : 0);
  // A fixed name comes before a parameter, as in the router.
  const matchers = patterns
    .toSorted((a, b) => loose(a) - loose(b))
    .map((pattern) => {
      const source = pattern
        .split("/")
        .map((part) =>
          /^\[\.{3}/.test(part)
            ? ".+"
            : part.startsWith("[")
              ? "[^/]+"
              : part.replace(/[.*+?^${}()|\\]/g, "\\$&"),
        )
        .join("/");
      return { pattern, matches: new RegExp(`^${source}$`) };
    });
  return {
    all: [...new Set(patterns.map(screen))].sort(),
    of: (route) => {
      const found = known.has(route)
        ? route
        : matchers.find(({ matches }) => matches.test(route))?.pattern;
      return found === undefined ? null : screen(found);
    },
  };
};
