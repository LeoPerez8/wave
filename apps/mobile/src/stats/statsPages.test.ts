import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ComponentType } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const scope = {
  /** What each ranking's read answers, by name. */
  rankings: {} as Record<string, unknown>,
  /** The period of what is shown while the chosen one is read. */
  of: undefined as string | undefined,
  listening: undefined as unknown,
  opened: [] as unknown[],
  mounts: 0,
};
Object.assign(globalThis, { __statsPages: scope });

const ROUTES = ["[ranking]", "time-listened", "genres"].map((route) =>
  import.meta.resolve(`../app/library/stats/${route}.tsx`),
);
const ranking = (name: string) => `() => globalThis.__statsPages.rankings.${name}`;
const VIEWS = {
  NothingPlayed: `"nothing"`,
  PeriodTabs: `"periods"`,
  RankingTabs: `(props) => {
    react.useState(() => globalThis.__statsPages.mounts++);
    return react.createElement("toggles", props);
  }`,
  RankedSongList: `({ header }) => header ?? null`,
  RankedAlbumList: `({ header }) => header ?? null`,
  RankedArtistList: `({ header }) => header ?? null`,
  statsSongsContext: `() => ({})`,
};
const react = `const react = await import(${JSON.stringify(import.meta.resolve("react"))});`;
const [rankings, timeListened, genres] = await loadWithStubs<{ default: ComponentType }[]>(
  ROUTES,
  stubImports(ROUTES, /^(?:react|@wave\/core)$/, {
    "react-native": { View: `"view"` },
    "expo-router": { useLocalSearchParams: `() => ({ ranking: "songs", period: "week" })` },
    "@/localisation/localisation": {
      useLocalisation: `await (async () => {
        const { catalogueOf } = await import(${JSON.stringify(import.meta.resolve("@wave/core"))});
        const localisation = { language: "en", strings: catalogueOf("en") };
        return () => localisation;
      })()`,
    },
    "@/lib/screenTiming": { useScreenContent: `() => {}` },
    "@/catalog/grid": { CELL: "8", grid: "{ margin: 24, row: 56 }" },
    "@/catalog/TitledSection": { TitledSection: `"section"` },
    "@/components/EmptyState": { EmptyState: `"empty"` },
    "@/components/ScreenHeader": { ScreenHeader: `"header"` },
    "@/components/StagedSections": { StagedSections: `({ children }) => children` },
    "@/pageGradient/PageGradient": { PageTopGradient: `"gradient"` },
    "@/library/routes": {
      openStatsGenre: `(...args) => globalThis.__statsPages.opened.push(args)`,
      openHistoryAt: `() => {}`,
    },
    "@/stats/hooks": {
      STATS_OPENING_PERIOD: `"month"`,
      useTopSongs: ranking("songs"),
      useTopAlbums: ranking("albums"),
      useTopArtists: ranking("artists"),
      useStatsGenres: ranking("genres"),
      useStatsListening: `() => globalThis.__statsPages.listening`,
      usePeriodOf: `(_, period) => globalThis.__statsPages.of ?? period`,
    },
    "@/stats/firstPlayRead": { useFirstListedPlay: `() => 0` },
    "@/stats/genreMonthsRead": { useGenreMonths: `() => null` },
    "@/stats/GenrePodium": { GenrePodium: `"podium"` },
    "@/stats/GenreShares": { GenreShares: `"shares"` },
    "@/stats/GenreMonths": { GenreMonths: `"months"` },
    "@/stats/BarChart": { BarChart: `"chart"` },
    "@/stats/MostListened": { MostListened: `"most"` },
    "@/motion/MotionSlot": { MotionSlot: "({children})=>children" },
    "@/stats/StatFacts": { StatFacts: `"facts"` },
    "@/stats/StatsPage": { StatsPage: `({ children }) => children` },
    "@/stats/StatsViews": {
      ...VIEWS,
      RankingTabs: `await (async () => { ${react} return ${VIEWS.RankingTabs}; })()`,
    },
  }),
);

const withPage = (
  page: { default: ComponentType } | undefined,
  check: (all: (type: string) => ReturnType<ReactTestRenderer["root"]["findAllByType"]>) => void,
) => {
  let tree: ReactTestRenderer | undefined;
  try {
    act(() => {
      tree = create(createElement(page!.default));
    });
    check((type) => tree!.root.findAllByType(type as never));
  } finally {
    act(() => tree?.unmount());
    scope.of = undefined;
  }
};

test("Most played's tabs stay mounted across its rankings and with nothing played", () => {
  scope.rankings = { songs: [{}], artists: [{}], albums: [] };
  scope.mounts = 0;
  withPage(rankings, (all) => {
    for (const chosen of ["artists", "albums", "songs"]) {
      act(() => all("toggles")[0]!.props.onChange(chosen));
      assert.equal(all("nothing").length, chosen === "albums" ? 1 : 0);
      assert.equal(all("toggles")[0]!.props.ranking, chosen);
    }
    assert.equal(scope.mounts, 1);
  });
});

test("an empty ranking names its own period while the chosen one is read", () => {
  scope.rankings = { songs: [] };
  scope.of = "week";
  withPage(rankings, (all) => {
    act(() => all("periods")[0]!.props.onChange("year"));
    assert.equal(all("nothing")[0]!.props.period, "week");
  });
});

test("Time listened with nothing played names its own period while the chosen one is read", () => {
  scope.listening = { period: "week", plays: 0, listenedMs: 0, spans: [] };
  withPage(timeListened, (all) => {
    act(() => all("periods")[0]!.props.onChange("year"));
    assert.equal(all("nothing")[0]!.props.period, "week");
  });
});

test("a genre opens over the period of the genres shown", () => {
  scope.rankings = { genres: [{}] };
  scope.of = "week";
  scope.opened = [];
  withPage(genres, (all) => {
    act(() => all("periods")[0]!.props.onChange("year"));
    all("podium")[0]!.props.onOpen({ key: "rock" });
    all("shares")[0]!.props.onOpen({ key: "rock" });
    assert.deepEqual(scope.opened, [
      ["rock", "week"],
      ["rock", "week"],
    ]);
  });
});

test("Time listened changes the bars and totals together once the selected period is read", () => {
  const reading = (period: string, plays: number) => ({
    period,
    plays,
    listenedMs: plays * 60000,
    spans: [
      { start: 1000, end: 2000, listenedMs: 60000, latestPlayId: 1 },
      { start: 2000, end: 3000, listenedMs: 60000, latestPlayId: 2 },
    ],
  });
  scope.listening = reading("week", 12);
  withPage(timeListened, (all) => {
    act(() => all("periods")[0]!.props.onChange("year"));
    assert.equal(all("chart")[0]!.props.period, "week");
    assert.equal(all("facts")[0]!.props.facts[0].value, "12 min");
    scope.listening = reading("year", 80);
    act(() => all("periods")[0]!.props.onChange("month"));
    assert.equal(all("chart")[0]!.props.period, "year");
    assert.equal(all("facts")[0]!.props.facts[0].value, "1 h 20 min");
  });
});
