import assert from "node:assert/strict";
import { test } from "node:test";
import { longListBurstPace } from "@wave/core";
import * as Effect from "effect/Effect";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { reactCompilerBuilds, stubModule } from "../perf/reactCompilerBuilds.ts";

// The Stats hooks as written and as the React Compiler builds them: an
// artist's block reads Stats again on the same changes, and the rankings draw
// the shared queries `readyScreens.ts` keeps from startup.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/** Every Stats read the hooks start, as `method args`. */
const reads: string[] = [];
const stats = {
  listening: (period: string) =>
    Effect.sync(() => {
      reads.push(`listening ${period}`);
      return { period, plays: 0, listenedMs: 0, spans: [] };
    }),
  genres: (period: string) =>
    Effect.sync(() => {
      reads.push(`genres ${period}`);
      return [];
    }),
  genre: () => Effect.succeed(null),
  artist: (artistId: number) =>
    Effect.sync(() => {
      reads.push(`artist ${artistId}`);
      return { played: false };
    }),
  topSongs: (period: string, limit: number) =>
    Effect.sync(() => {
      reads.push(`topSongs ${period} ${limit}`);
      return [];
    }),
  topAlbums: (period: string, limit: number) =>
    Effect.sync(() => {
      reads.push(`topAlbums ${period} ${limit}`);
      return [];
    }),
  topArtists: (period: string, limit: number) =>
    Effect.sync(() => {
      reads.push(`topArtists ${period} ${limit}`);
      return [];
    }),
};
/** The shared queries' results, by key, and the keys the hooks drew. */
const results = new Map<string, unknown>();
const drawn: string[] = [];
const traits = new Map<string, { burstPace?: (value: unknown) => number }>();
let resultsVersion = 0;
const resultListeners = new Set<() => void>();
const answer = (key: string, value: unknown): void => {
  results.set(key, value);
  resultsVersion++;
  for (const listener of resultListeners) listener();
};
const statsHooksTest = {
  stats,
  language: "en",
  results,
  drawn,
  traits,
  version: () => resultsVersion,
  subscribe: (listener: () => void) => {
    resultListeners.add(listener);
    return () => resultListeners.delete(listener);
  },
};
/** Home's sight: whether it is in view, as `useScreenSight` gives it. */
let inView = true;
const sightListeners = new Set<(visible: boolean) => void>();
const sight = {
  visible: () => inView,
  subscribe: (listener: (visible: boolean) => void) => {
    sightListeners.add(listener);
    return () => sightListeners.delete(listener);
  },
};
const showHome = (visible: boolean): void => {
  inView = visible;
  for (const listener of sightListeners) listener(visible);
};
/** The Recaps known, and whether the last switch or push has settled. */
let recaps = [{ kind: "year", year: 2026 }];
let settled = true;
const recapListeners = new Set<() => void>();
const settledListeners = new Set<() => void>();
Object.assign(statsHooksTest, { sight, recaps: () => recaps, settled: () => settled });
Object.assign(statsHooksTest, { recapListeners, settledListeners });
Object.assign(globalThis, { __statsHooksTest: statsHooksTest });

const react = JSON.stringify(import.meta.resolve("react"));
const externalStore = JSON.stringify(import.meta.resolve("@wave/client/externalStore"));
const playHistory = stubModule(
  `import { makeExternalStore } from ${externalStore};
   export const playHistoryVersion = makeExternalStore(0);`,
);
type Hooks = typeof import("./hooks.ts");
const builds = await reactCompilerBuilds<Hooks>(new URL("./hooks.ts", import.meta.url).href, {
  // The screen is focused for the whole test.
  "expo-router": stubModule(
    `import { useEffect } from ${react};
       export const useFocusEffect = (callback) => useEffect(() => callback(), [callback]);`,
  ),
  "react-native": stubModule(
    `export const AppState = { currentState: "active", addEventListener: () => ({ remove() {} }) };`,
  ),
  "@/lib/backgroundWork": stubModule(
    `const t = globalThis.__statsHooksTest;
       export const settledOrAway = { settled: () => t.settled(), subscribe: (listener) => {
         t.settledListeners.add(listener); return () => t.settledListeners.delete(listener); } };`,
  ),
  "@/library/runtime": stubModule(
    `import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
       export const appRuntime = { runPromise: (effect) => Effect.runPromise(effect) };`,
  ),
  "./Stats": stubModule(
    `export const Stats = { use: (read) => read(globalThis.__statsHooksTest.stats) };`,
  ),
  "@/playback/PlayHistory": playHistory,
  "@/nowPlaying/sheet": stubModule(
    `export const isNowPlayingShown = () => false;
       export const onNowPlayingShownChange = () => () => {};`,
  ),
  "@/lib/screenSight": stubModule(
    `export const useScreenSight = () => globalThis.__statsHooksTest.sight;`,
  ),
  "@/localisation/localisation": stubModule(
    `export const useLocalisation = () => ({ language: globalThis.__statsHooksTest.language });`,
  ),
  "@/library/sharedQueries": stubModule(
    `import { useSyncExternalStore } from ${react};
       const t = () => globalThis.__statsHooksTest;
       export const libraryQuery = (key, reads, read, traits = {}) => ({ key, reads, read, traits });
       export const useLibraryQuery = (query, initial) => {
         useSyncExternalStore(t().subscribe, t().version);
         if (query === null) return initial;
         t().drawn.push(query.key);
         t().traits.set(query.key, query.traits);
         return t().results.has(query.key) ? t().results.get(query.key) : initial;
       };
       export const libraryQueryResult = async (query) => t().results.get(query.key);`,
  ),
  "./dismissedRecaps": stubModule(`export const getDismissedRecaps = () => [];`),
  "./recapAvailabilityLive": stubModule(
    `const t = globalThis.__statsHooksTest;
       export const knownRecaps = () => t.recaps();
       export const onKnownRecaps = (listener) => {
         t.recapListeners.add(listener); return () => t.recapListeners.delete(listener); };
       export const useRecapAvailability = () => { throw Error("Home started discovery"); };`,
  ),
});

function Block({ hooks, artistId, songs }: { hooks: Hooks; artistId: number; songs: unknown[] }) {
  hooks.useArtistStats(artistId, songs);
  return null;
}

function Ranking({
  hooks,
  period,
  limit,
}: {
  hooks: Hooks;
  period: "month" | "week";
  limit: number;
}) {
  const top = hooks.useTopSongs(period, limit);
  return top === undefined ? null : createElement("ranking", { first: top[0] });
}

/** Lets started reads finish and their results render. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

for (const [build, hooks] of Object.entries(builds)) {
  test(`${build}: an artist's stats are read again when the page's songs or the artist change`, async () => {
    reads.length = 0;
    const first = [{ id: 1 }];
    let renderer: ReactTestRenderer | undefined;
    try {
      await act(() => {
        renderer = create(createElement(Block, { hooks, artistId: 7, songs: first }));
      });
      await settle();
      assert.deepEqual(reads, ["artist 7"]);

      await act(() => renderer!.update(createElement(Block, { hooks, artistId: 7, songs: first })));
      await settle();
      assert.deepEqual(reads, ["artist 7"], "the same songs aren't read again");

      await act(() =>
        renderer!.update(createElement(Block, { hooks, artistId: 7, songs: [{ id: 1 }] })),
      );
      await settle();
      assert.deepEqual(reads, ["artist 7", "artist 7"], "a scan's new songs re-read the stats");

      await act(() => renderer!.update(createElement(Block, { hooks, artistId: 8, songs: first })));
      await settle();
      assert.deepEqual(reads, ["artist 7", "artist 7", "artist 8"]);
    } finally {
      await act(() => renderer?.unmount());
    }
  });

  test(`${build}: an artist's stats are read again in the app's new language`, async () => {
    reads.length = 0;
    const songs = [{ id: 1 }];
    let renderer: ReactTestRenderer | undefined;
    try {
      await act(() => {
        renderer = create(createElement(Block, { hooks, artistId: 7, songs }));
      });
      await settle();
      statsHooksTest.language = "pt-BR";
      await act(() => renderer!.update(createElement(Block, { hooks, artistId: 7, songs })));
      await settle();
      assert.deepEqual(reads, ["artist 7", "artist 7"]);
    } finally {
      statsHooksTest.language = "en";
      await act(() => renderer?.unmount());
    }
  });
}

function Genres({ hooks, period }: { hooks: Hooks; period: "week" | "all" }) {
  const genres = hooks.useStatsGenres(period);
  const of = hooks.usePeriodOf(genres, period);
  return genres === undefined ? null : createElement("genres", { first: genres[0], of });
}

function Listening({ hooks }: { hooks: Hooks }) {
  const listening = hooks.useStatsListening("month");
  return listening === undefined ? null : createElement("listening", { first: listening });
}

function Genre({ hooks }: { hooks: Hooks }) {
  hooks.useStatsGenre("rock", "month");
  return null;
}

const shownFirst = (renderer: ReactTestRenderer | undefined): unknown => {
  const json = renderer?.toJSON();
  return json === null || json === undefined || Array.isArray(json) ? undefined : json.props.first;
};

const shownOf = (renderer: ReactTestRenderer | undefined): unknown =>
  renderer?.root.findByType("genres" as never).props.of;

const reset = (): void => {
  results.clear();
  drawn.length = 0;
};

for (const [build, hooks] of Object.entries(builds)) {
  test(`${build}: Stats draws the queries kept at startup, re-read on plays and songs`, async () => {
    reset();
    answer("stats:topSongs:month:10", ["kept"]);
    let renderer: ReactTestRenderer | undefined;
    try {
      await act(() => {
        renderer = create(createElement(Ranking, { hooks, period: "month", limit: 10 }));
      });
      assert.equal(shownFirst(renderer), "kept", "the first frame draws what memory holds");
      const kept = new Map(hooks.statsOpeningQueries().map((query) => [query.key, query]));
      assert.ok(kept.has("stats:topSongs:month:10"), "the drawn query is the one kept");
      assert.deepEqual(kept.get("stats:topSongs:month:10")?.reads, { plays: true, tracks: true });
      reads.length = 0;
      await Effect.runPromise(kept.get("stats:topSongs:month:10")!.read as Effect.Effect<unknown>);
      assert.deepEqual(reads, ["topSongs month 10"]);
    } finally {
      await act(() => renderer?.unmount());
    }
  });

  test(`${build}: See all draws Stats' top until its own ranking answers`, async () => {
    reset();
    answer("stats:topSongs:month:10", ["top"]);
    let renderer: ReactTestRenderer | undefined;
    try {
      await act(() => {
        renderer = create(createElement(Ranking, { hooks, period: "month", limit: 100 }));
      });
      assert.equal(shownFirst(renderer), "top");
      await act(() => answer("stats:topSongs:month:100", ["all"]));
      assert.equal(shownFirst(renderer), "all");
    } finally {
      await act(() => renderer?.unmount());
    }
  });

  test(`${build}: a period just chosen keeps the last ranking until its own answers`, async () => {
    reset();
    const violet = { id: "violet", position: 1 };
    const blue = { id: "blue", position: 2 };
    answer("stats:topSongs:month:10", [violet, blue]);
    let renderer: ReactTestRenderer | undefined;
    try {
      await act(() => {
        renderer = create(createElement(Ranking, { hooks, period: "month", limit: 10 }));
      });
      await act(() =>
        renderer!.update(createElement(Ranking, { hooks, period: "week", limit: 10 })),
      );
      assert.equal(
        shownFirst(renderer),
        violet,
        "the displayed song identity stays stable while loading",
      );
      await act(() => answer("stats:topSongs:week:10", [blue, violet]));
      assert.equal(
        shownFirst(renderer),
        blue,
        "the shared song moves into its new period position",
      );
    } finally {
      await act(() => renderer?.unmount());
    }
  });

  test(`${build}: genre stats follow the selected period, keeping the last until it answers`, async () => {
    reset();
    answer("stats:genres:week", ["rock"]);
    let renderer: ReactTestRenderer | undefined;
    try {
      await act(() => {
        renderer = create(createElement(Genres, { hooks, period: "week" }));
      });
      assert.equal(shownFirst(renderer), "rock");
      await act(() => renderer!.update(createElement(Genres, { hooks, period: "all" })));
      assert.equal(shownFirst(renderer), "rock");
      assert.equal(shownOf(renderer), "week", "the genres shown are still the week's");
      assert.ok(drawn.includes("stats:genres:all"));
      await act(() => answer("stats:genres:all", ["jazz"]));
      assert.equal(shownFirst(renderer), "jazz");
      assert.equal(shownOf(renderer), "all");
    } finally {
      await act(() => renderer?.unmount());
    }
  });
}

for (const [build, hooks] of Object.entries(builds)) {
  test(`${build}: the total and its bars are read again once the local day changes`, async (t) => {
    reset();
    const midnight = new Date(2026, 10, 21).getTime();
    t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: midnight - 60_000 });
    let renderer: ReactTestRenderer | undefined;
    try {
      act(() => {
        renderer = create(createElement(Listening, { hooks }));
      });
      const yesterday = drawn.at(-1)!;
      assert.ok(
        hooks.statsOpeningQueries().some(({ key }) => key === yesterday),
        "the query drawn is the one kept from startup",
      );
      act(() => answer(yesterday, "yesterday"));
      act(() => t.mock.timers.tick(61_000));
      assert.notEqual(drawn.at(-1), yesterday);
      assert.equal(shownFirst(renderer), "yesterday", "it stays until today's answers");
      act(() => answer(drawn.at(-1)!, "today"));
      assert.equal(shownFirst(renderer), "today");
    } finally {
      act(() => renderer?.unmount());
      t.mock.timers.reset();
    }
  });

  test(`${build}: a new day's total drops the query of the day before`, (t) => {
    const total = () =>
      hooks.statsOpeningQueries().find(({ key }) => key.startsWith("stats:listening:"))!;
    const day = new Date(2026, 9, 5, 12).getTime();
    t.mock.timers.enable({ apis: ["Date"], now: day });
    const first = total();
    assert.equal(total(), first, "one query a day");
    t.mock.timers.setTime(day + 24 * 60 * 60 * 1000);
    assert.notEqual(total().key, first.key);
    t.mock.timers.setTime(day);
    assert.equal(total().key, first.key);
    assert.notEqual(total(), first, "the old day's isn't held");
  });

  test(`${build}: a genre's long list paces its reads as other long lists do`, async () => {
    reset();
    let renderer: ReactTestRenderer | undefined;
    try {
      act(() => {
        renderer = create(createElement(Genre, { hooks }));
      });
      const pace = traits.get(drawn.at(-1)!)?.burstPace;
      assert.equal(pace?.({ songs: Array(2000), artists: [] }), longListBurstPace(2000));
      assert.equal(pace?.(null), 0);
    } finally {
      act(() => renderer?.unmount());
    }
  });
}

// Every Settings push and tab switch hides Home and shows it again: with the
// same Recap to announce, Home isn't drawn for it (#1439).
for (const [build, hooks] of Object.entries(builds)) {
  test(`${build}: hiding and showing Home again with the same Recap doesn't draw Home`, async () => {
    let renders = 0;
    let announced: unknown;
    function Home() {
      renders++;
      announced = hooks.useRecapToAnnounce();
      return null;
    }
    let renderer: ReactTestRenderer | undefined;
    try {
      await act(() => {
        renderer = create(createElement(Home));
      });
      const first = announced;
      assert.deepEqual(first, { kind: "year", year: 2026 });
      const drawn = renders;
      await act(() => showHome(false));
      await act(() => showHome(true));
      assert.equal(renders, drawn);
      assert.equal(announced, first);
    } finally {
      showHome(true);
      await act(() => renderer?.unmount());
    }
  });

  // Taken as Home came back, the card arrived over a Home already on screen and pushed it (#3358).
  test(`${build}: a Recap found while Home is hidden is in place before Home shows again`, async () => {
    const drawn: unknown[] = [];
    const Home = () => {
      drawn.push(hooks.useRecapToAnnounce());
      return null;
    };
    const found = { kind: "year", year: 2026 };
    let renderer: ReactTestRenderer | undefined;
    try {
      recaps = [];
      await act(() => {
        renderer = create(createElement(Home));
      });
      recaps = [found];
      await act(() => {
        for (const changed of recapListeners) changed();
      });
      assert.equal(drawn.at(-1), null, "nothing moves while Home is in sight");
      settled = false;
      await act(() => showHome(false));
      assert.equal(drawn.at(-1), null, "nor while Home is still leaving");
      settled = true;
      await act(() => {
        for (const changed of settledListeners) changed();
      });
      assert.deepEqual(drawn.at(-1), found);

      recaps = [{ kind: "year", year: 2027 }, found];
      await act(() => {
        for (const changed of recapListeners) changed();
      });
      assert.deepEqual(drawn.at(-1), { kind: "year", year: 2027 }, "found with Home hidden");

      recaps = [];
      const before = drawn.length;
      await act(() => showHome(true));
      assert.equal(drawn.length, before, "the return itself draws nothing");
    } finally {
      recaps = [found];
      settled = true;
      showHome(true);
      await act(() => renderer?.unmount());
    }
  });
}
