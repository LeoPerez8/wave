import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/** Each query drawn, and what was read so far, by key. */
const drawn: string[] = [];
const results = new Map<string, unknown>();
Object.assign(globalThis, { __pageDays: { drawn, results } });

const MODULES = [
  "./songStatsQuery.ts",
  "./statsSongsRead.ts",
  "./discovery.ts",
  "./statsHabitsRead.ts",
  "./taste.ts",
  "./genreMonthsRead.ts",
].map((path) => import.meta.resolve(path));
const [songStats, songLists, discovery, habits, taste, genreMonths] = await loadWithStubs<
  [
    typeof import("./songStatsQuery.ts"),
    typeof import("./statsSongsRead.ts"),
    typeof import("./discovery.ts"),
    typeof import("./statsHabitsRead.ts"),
    typeof import("./taste.ts"),
    typeof import("./genreMonthsRead.ts"),
  ]
>(
  MODULES as never,
  {
    "react-native": stubModule(
      "export const AppState = { addEventListener: () => ({ remove() {} }) };",
    ),
    ...stubImports(MODULES, /^(?:react|effect\/.*|@wave\/.*|@\/home\/useLocalDay)$/, {
      "@/library/sharedQueries": {
        libraryQuery: `(key) => ({ key })`,
        libraryQueryInSight: `() => true`,
        useLibraryQuery: `({ key }) => {
        globalThis.__pageDays.drawn.push(key);
        return globalThis.__pageDays.results.get(key);
      }`,
      },
      "@/localisation/localisation": { useLocalisation: `() => ({ language: "en" })` },
    }),
  },
  { compiled: true },
);

const PAGES: Record<string, () => unknown> = {
  "a song's stats": () => songStats.useSongStats({ trackId: 7 } as never),
  Songs: songLists.useStatsSongs,
  Discovery: discovery.useDiscovery,
  Habits: habits.useStatsHabits,
  "Taste and Library": taste.useStatsTaste,
  "Genres in 12 months": genreMonths.useGenreMonths,
};

for (const [page, usePage] of Object.entries(PAGES))
  test(`${page}: a read kept from before midnight isn't what the page shows after it`, (t) => {
    const midnight = new Date(2026, 10, 21).getTime();
    t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: midnight - 60_000 });
    drawn.length = 0;
    const seen: unknown[] = [];
    const shown = () => seen.at(-1);
    function Page() {
      seen.push(usePage());
      return null;
    }
    let tree: ReactTestRenderer | undefined;
    const open = () =>
      act(() => {
        tree = create(createElement(Page));
      });
    try {
      open();
      const yesterday = drawn.at(-1)!;
      results.set(yesterday, "yesterday");
      act(() => tree!.update(createElement(Page)));
      assert.equal(shown(), "yesterday");

      act(() => t.mock.timers.tick(61_000));
      assert.notEqual(drawn.at(-1), yesterday, "an open page reads the new day");
      assert.equal(shown(), "yesterday", "and keeps what it shows until that answers");

      act(() => tree!.unmount());
      open();
      assert.equal(shown(), undefined, "a page opened again doesn't draw yesterday's read");
    } finally {
      act(() => tree?.unmount());
      t.mock.timers.reset();
    }
  });
