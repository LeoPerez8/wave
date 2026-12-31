import assert from "node:assert/strict";
import { test } from "node:test";
import { stagedMounts } from "@wave/core";
import { Children, createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const scope = {
  opened: [] as unknown[],
  read: [] as string[],
  near: false,
  hours: undefined as unknown,
  newMusic: undefined as unknown,
  recaps: [] as unknown,
  songs: 7,
  params: {} as { period?: string },
  taste: undefined as unknown,
  lists: undefined as unknown,
  arrived: true,
  staged: undefined as unknown,
};
Object.assign(globalThis, { __stats: scope });

const MODULES = [
  "../app/library/stats/index.tsx",
  "./MostPlayed.tsx",
  "./StatsChartSections.tsx",
  "./StatsPageCards.tsx",
].map((path) => import.meta.resolve(path));
const opens = (name: string) => `(...args) => globalThis.__stats.opened.push(["${name}", ...args])`;
const reads = (name: string, answer: string) =>
  `() => { globalThis.__stats.read.push("${name}"); return ${answer}; }`;
const RANKED = `[1, 2, 3, 4, 5, 6, 7].slice(0, globalThis.__stats.songs).map((id) => ({ item: { id }, countedPlays: 9 }))`;

const [{ default: StatsScreen }] = await loadWithStubs<
  [typeof import("../app/library/stats/index.tsx")]
>(
  [MODULES[0]] as never,
  stubImports(
    MODULES,
    /^(?:react|@wave\/core|@\/stats\/(?:MostPlayed|StatsChartSections|StatsPageCards))$/,
    {
      "react-native": {
        View: `"view"`,
        useWindowDimensions: `() => ({ fontScale: 1, width: 400, height: 800 })`,
      },
      "expo-router": { useLocalSearchParams: `() => globalThis.__stats.params` },
      "@/lib/useListScroll": { useListScroll: `() => ({ scrollRef: null, scroll: null })` },
      "@/localisation/localisation": {
        useLocalisation: `await (async () => {
          const { catalogueOf } = await import(${JSON.stringify(import.meta.resolve("@wave/core"))});
          const localisation = { language: "en", strings: catalogueOf("en") };
          return () => localisation;
        })()`,
      },
      "@/lib/screenTiming": { useScreenContent: `() => {}` },
      "@/stats/StatsScroll": { StatsScroll: `"scroll"` },
      "@/catalog/grid": {
        CELL: "8",
        grid: "{ margin: 24, row: 56 }",
        twoLineRowHeight: `() => 56`,
      },
      "@/catalog/TitledSection": { TitledSection: `"section"` },
      "@/catalog/EntryRow": { EntryRow: `"row"` },
      "@/catalog/Artwork": { Artwork: `"cover"` },
      "@/components/Text": { Text: `"text"` },
      "@/motion/Press": { Press: `"press"` },
      "@/motion/MotionSlot": { MotionSlot: `({ children }) => children` },
      "@/home/ShelfSlot": { ShelfSlot: `({ children }) => children` },
      "@/motion/Crossfade": { Crossfade: `({ children }) => children` },
      "@/theme/useThemeColor": { useThemeColor: `() => "grey"` },
      "@tabler/icons-react-native/IconChevronRight": { default: `"chevron"` },
      "@wave/client/artworkUri": { artworkUri: `() => "file://cover"` },
      "./taste": { useStatsTaste: reads("taste", "globalThis.__stats.taste") },
      "./statsSongsRead": { useStatsSongs: reads("songLists", "globalThis.__stats.lists") },
      "@/chrome/chrome": { useChromeInset: `() => 0` },
      "@/components/ScreenHeader": {
        ScreenHeader: `"header"`,
        useOverlayHeaderHeight: `() => 90`,
      },
      "@/components/StagedSections": {
        StagedSections: `(props) => {
          globalThis.__stats.staged = props;
          return props.children;
        }`,
      },
      "@/lib/useTransitionOver": { useTransitionOver: `() => globalThis.__stats.arrived` },
      "@/library/routes": Object.fromEntries(
        [
          "openStatsGenre",
          "openStatsGenres",
          "openStatsSeeAll",
          "openStatsHabits",
          "openStatsDiscovery",
          "openStatsSongs",
          "openStatsTaste",
        ].map((name) => [name, opens(name)]),
      ),
      "@/stats/hooks": {
        STATS_OPENING_PERIOD: `"month"`,
        useRecaps: `() => globalThis.__stats.recaps`,
        usePeriodOf: `() => "week"`,
        useStatsListening: `() => ({})`,
        useTopSongs: `() => ${RANKED}`,
        useStatsGenres: `() => [{ family: { key: "rock", name: "Rock" }, share: 1 }]`,
      },
      "./hooks": {
        useTopArtists: reads("artists", RANKED),
        useTopAlbums: reads("albums", RANKED),
      },
      "@/stats/GenrePodium": { GenrePodium: `"podium"` },
      "@/stats/NearScreen": {
        NearScreen: `({ ready, children }) => {
          globalThis.__stats.ready = ready;
          return children(globalThis.__stats.near);
        }`,
      },
      "@/stats/StatsTotal": { StatsTotal: `"total"` },
      "@/stats/StatsViews": { NothingPlayed: `"nothing"`, PeriodTabs: `"periods"` },
      "./StatsViews": {
        RankedSongs: `"songs"`,
        RankedArtists: `"artists"`,
        RankedAlbums: `"albums"`,
        RankingTabs: `"toggles"`,
        statsSongsContext: `() => ({})`,
      },
      "@/stats/RecapEntry": { RecapsRow: `"recaps"` },
      "@/pageGradient/PageGradient": { PageTopGradient: `"gradient"` },
      "./discovery": {
        useDiscovery: reads("discovery", `({ newMusic: globalThis.__stats.newMusic })`),
      },
      "./DiscoveryViews": { NewMusic: `"newMusic"` },
      "./HabitCharts": { HoursMap: `"hoursMap"` },
      "./statsHabitsRead": {
        useStatsHabits: reads("habits", `({ hours: globalThis.__stats.hours })`),
      },
    },
  ),
);

const withScreen = (check: (tree: ReactTestRenderer) => void) => {
  scope.opened = [];
  scope.read = [];
  let tree: ReactTestRenderer | undefined;
  try {
    act(() => {
      tree = create(createElement(StatsScreen));
    });
    check(tree!);
  } finally {
    act(() => tree?.unmount());
  }
};
const all = (tree: ReactTestRenderer, type: string) => tree.root.findAllByType(type as never);

test("Stats shows its sections in order, each opening its page, and reads no other page's plays", () => {
  scope.near = false;
  withScreen((tree) => {
    const shown = tree.root
      .findAll((node) => ["total", "row", "press", "section"].includes(node.type as string))
      .map(({ type, props }) => props.title ?? props.label ?? props.accessibilityLabel ?? type);
    assert.deepEqual(shown, [
      "total",
      "Taste and Library",
      "Songs",
      "Most played",
      "Genres",
      "Map of hours",
      "Discovery",
    ]);
    for (const section of all(tree, "section")) section.props.open.onPress();
    assert.deepEqual(scope.opened, [
      ["openStatsSeeAll", "songs", "month"],
      ["openStatsGenres", "month"],
      ["openStatsHabits"],
      ["openStatsDiscovery"],
    ]);
    assert.deepEqual(
      all(tree, "section").map(({ props }) => [props.open.hint, props.note]),
      [
        ["Opens Most played", undefined],
        ["Opens Genres", undefined],
        ["Opens Habits", "Last 12 months"],
        ["Opens Discovery", "Last 30 days"],
      ],
    );
    assert.deepEqual(scope.read, []);
  });
});

test("Stats opens on 30 days, and on the route's period for that visit alone", () => {
  const opensOn = () => {
    let period: unknown;
    withScreen((tree) => {
      period = all(tree, "periods")[0]!.props.period;
    });
    return period;
  };
  assert.equal(opensOn(), "month");
  try {
    scope.params = { period: "week" };
    assert.equal(opensOn(), "week");
  } finally {
    scope.params = {};
  }
  assert.equal(opensOn(), "month");
});

test("Stats' first frame has the sections in sight, and the others wait for the page to arrive", (t) => {
  t.after(() => {
    scope.arrived = true;
    scope.recaps = [];
  });
  scope.arrived = false;
  scope.recaps = [{}];
  withScreen(() => {
    const { children, estimate, viewport, waitFor } = scope.staged as {
      children: unknown;
      estimate: (index: number) => number;
      viewport: number;
      waitFor: boolean;
    };
    const estimates = Children.toArray(children as never).map((_, index) => estimate(index));
    // The Recaps, the tabs, the total, Nothing played's empty slot, the cards and Most played.
    assert.equal(stagedMounts({ estimates, viewport })[0], 6);
    assert.equal(stagedMounts({ estimates, viewport: viewport - 100 })[0], 5);
    assert.equal(waitFor, false);
  });
});

test("Most played opens on five songs, and keeps its toggle across periods", () => {
  withScreen((tree) => {
    assert.equal(all(tree, "songs")[0]!.props.ranking.length, 5);
    act(() => all(tree, "toggles")[0]!.props.onChange("artists"));
    act(() => all(tree, "periods")[0]!.props.onChange("week"));
    assert.equal(all(tree, "songs").length, 0);
    assert.equal(all(tree, "artists")[0]!.props.ranking.length, 5);
    assert.ok(!scope.read.includes("albums"));
    all(tree, "section")[0]!.props.open.onPress();
    assert.deepEqual(scope.opened, [["openStatsSeeAll", "artists", "week"]]);
  });
});

test("Most played keeps five rows' height whatever the toggle and however few the songs", () => {
  scope.songs = 2;
  try {
    withScreen((tree) => {
      const height = () => all(tree, "toggles")[0]!.parent!.props.children[1].props.style.minHeight;
      assert.equal(height(), 5 * 56);
      act(() => all(tree, "toggles")[0]!.props.onChange("artists"));
      assert.equal(height(), 5 * 56);
    });
  } finally {
    scope.songs = 7;
  }
});

test("a song tapped in Most played queues every song already read", () => {
  withScreen((tree) => {
    const { ranking, queued } = all(tree, "songs")[0]!.props;
    assert.equal(ranking.length, 5);
    assert.equal(queued.length, 7);
    assert.equal(queued[0], ranking[0]);
  });
});

test("a genre opens over the period of the genres shown, not one still being read", () => {
  withScreen((tree) => {
    all(tree, "podium")[0]!.props.onOpen({ key: "rock" });
    assert.deepEqual(scope.opened, [["openStatsGenre", "rock", "week"]]);
  });
});

test("the last charts wait for the Recaps too, whose row stands over them", () => {
  try {
    scope.recaps = undefined;
    withScreen(() => assert.equal((scope as { ready?: boolean }).ready, false));
    scope.recaps = [];
    withScreen(() => assert.equal((scope as { ready?: boolean }).ready, true));
  } finally {
    scope.recaps = [];
  }
});

test("near the screen the last charts are read, and one with too little to say is a row", () => {
  scope.near = true;
  scope.hours = [{}];
  scope.newMusic = null;
  withScreen((tree) => {
    assert.deepEqual(scope.read, ["taste", "songLists", "habits", "discovery"]);
    assert.equal(all(tree, "hoursMap").length, 1);
    assert.equal(all(tree, "newMusic").length, 0);
    const row = all(tree, "row").at(-1)!;
    assert.equal(row.props.label, "Discovery");
    row.props.onPress();
    assert.deepEqual(scope.opened, [["openStatsDiscovery"]]);
  });
});

test("the two cards say a fact of their page, and open it", () => {
  const cards = () => {
    let said: unknown[] = [];
    withScreen((tree) => {
      for (const card of all(tree, "press")) card.props.onPress();
      said = all(tree, "press").map(({ props }) => props.accessibilityLabel);
    });
    return said;
  };
  scope.near = true;
  scope.taste = { age: 38, library: { share: 0.45 } };
  scope.lists = [
    {
      kind: "skipped",
      songs: [
        {
          item: { source: "library", track: { title: "Low Tide" } },
          reason: { kind: "skipped", times: 6, of: 6 },
        },
      ],
    },
  ];
  assert.deepEqual(cards(), [
    "Taste and Library, Your musical age 38 years old",
    "Songs, Low Tide, Skipped 6 of 6 times",
  ]);
  assert.deepEqual(scope.opened, [["openStatsTaste"], ["openStatsSongs"]]);

  const [{ songs }] = scope.lists as [{ songs: { reason: unknown }[] }];
  songs[0]!.reason = { kind: "finished", times: 9, of: 10 };
  assert.equal(cards()[1], "Songs, Low Tide, Heard to the end: 9 of 10 times");

  scope.taste = { age: null, library: { share: 0.45 } };
  scope.lists = [];
  assert.deepEqual(cards(), ["Taste and Library, Library heard 45%", "Songs, Nothing here yet"]);
  const decades = { bars: [{ decade: 1990, plays: 12 }], strongest: 0, percent: 100 };
  scope.taste = { age: null, library: null, decades };
  assert.equal(cards()[0], "Taste and Library, 1990s 100%");
  scope.taste = { age: null, library: null, decades: null };
  assert.equal(cards()[0], "Taste and Library, Not enough plays yet");
});
