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
  language: "en",
  played: [] as unknown[],
  discovery: undefined as unknown,
  opened: [] as unknown[],
  mounts: 0,
};
Object.assign(globalThis, { __statsPages: scope });

const ROUTES = ["[ranking]", "time-listened", "genres", "discovery"].map((route) =>
  import.meta.resolve(`../app/library/stats/${route}.tsx`),
);
const statsViews = import.meta.resolve("./StatsViews.tsx");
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
const [rankings, timeListened, genres, discovery] = await loadWithStubs<
  { default: ComponentType }[]
>(
  ROUTES,
  stubImports([...ROUTES, statsViews], /^(?:react|@wave\/core|@\/lib\/usePositions)$/, {
    "react-native": { View: `"view"` },
    "expo-router": { useLocalSearchParams: `() => ({ ranking: "songs", period: "week" })` },
    "@/localisation/localisation": {
      useLocalisation: `await (async () => {
        const { catalogueOf } = await import(${JSON.stringify(import.meta.resolve("@wave/core"))});
        return () => {
          const { language } = globalThis.__statsPages;
          return { language, strings: catalogueOf(language) };
        };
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
    "@/components/Text": { Text: `"text"` },
    "@/components/UnderlinedTabs": { UnderlinedTabs: `"tabs"`, sectionTabMargins: "{}" },
    "@/stats/discovery": { useDiscovery: `() => globalThis.__statsPages.discovery` },
    "@/stats/DiscoveryViews": {
      NewMusic: `"split"`,
      PlaySources: `"sources"`,
      DiscoveredArtistRow: `"artist"`,
    },
    "@/chrome/chrome": { useChromeInset: `() => 0` },
    "@/lib/useListScroll": { useListScroll: `() => ({ listProps: {} })` },
    "@/playback/snapshotSongs": {
      playRankedSongs: `(...args) => globalThis.__statsPages.played.push(args)`,
    },
    "@/selection/useListSelection": { useListSelection: `() => ({ end: () => {} })` },
    "@/songs/mixedSongs": { mixedSongEntry: `item => item` },
    "@/songs/SongList": {
      SongList: `await (async () => {
        ${react}
        return ({ data, keyExtractor, song, renderSlot, onPlay, animated, itemLayoutAnimation, itemEntering, itemExiting, ListHeaderComponent, ListFooterComponent }) => {
          // As Legend List does when its data changes: the last render's functions read the new rows.
          const last = react.useRef({ keyExtractor, song });
          data.forEach((item, index) => {
            last.current.keyExtractor(item, index);
            last.current.song(item);
          });
          react.useLayoutEffect(() => { last.current = { keyExtractor, song }; });
          return react.createElement("list", { animated, itemLayoutAnimation, itemEntering, itemExiting }, ListHeaderComponent, ...data.map((item, index) =>
            song(item) === null ? renderSlot({ item, index }) : react.createElement("song", { entry: item, onPress: () => onPlay(item) })
          ), ListFooterComponent);
        };
      })()`,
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
    "@/motion/Arrival": { Arrival: "({children})=>children" },
    "@/motion/MotionSlot": { MotionSlot: "({children})=>children" },
    "@/stats/StatFacts": { StatFacts: `"facts"` },
    "@/stats/StatsPage": { StatsPage: `({ children }) => children` },
    "@/stats/StatsViews": {
      ...VIEWS,
      useRankedSongRows: `(await import(${JSON.stringify(statsViews)})).useRankedSongRows`,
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
    scope.language = "en";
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

const entries = (kind: string, length: number) =>
  Array.from({ length }, (_, index) =>
    kind === "artist"
      ? { item: { id: kind + index }, countedPlays: 1, stayed: true }
      : { item: { source: "ytMusic", song: { videoId: kind + index } }, countedPlays: 1 },
  );

test("A Discovery preview tap plays the full ranking from the tapped song", () => {
  const songs = entries("song", 7);
  scope.discovery = { songs, artists: [], newMusic: null, sources: [] };
  scope.played = [];
  withPage(discovery, (all) => {
    assert.equal(all("song").length, 5);
    act(() => all("song")[3]!.props.onPress());
    assert.deepEqual(scope.played, [
      [songs.map(({ item }) => item), 3, { kind: "stats", id: "discovery" }],
    ]);
  });
});

test("Discovery remembers each tab's expansion and reaches artists beyond the tenth", () => {
  const songs = entries("song", 6);
  const artists = entries("artist", 12);
  scope.discovery = { songs, artists, newMusic: {}, sources: [{}] };
  withPage(discovery, (all) => {
    assert.equal(all("list")[0]!.props.animated, true);
    assert.ok(all("list")[0]!.props.itemLayoutAnimation);
    assert.ok(all("list")[0]!.props.itemEntering);
    assert.ok(all("list")[0]!.props.itemExiting);
    const select = (tab: string) => act(() => all("tabs")[0]!.props.onSelect(tab));
    const section = () => all("section").find(({ props }) => props.action)!.props;
    const toggle = () => act(() => section().action.onPress());
    const check = (title: string, label: string, rows: typeof songs) => {
      assert.equal(section().title, title);
      assert.equal(section().action.label, label);
      const kind = title === "Songs discovered" ? "song" : "artist";
      assert.deepEqual(
        all(kind).map(({ props }) => props.entry),
        rows,
      );
      assert.equal(all("split").length, 1);
      assert.equal(all("sources").length, 1);
    };
    check("Songs discovered", "See all", songs.slice(0, 5));
    toggle();
    check("Songs discovered", "Show less", songs);
    select("artists");
    check("Artists discovered", "See all", artists.slice(0, 5));
    toggle();
    check("Artists discovered", "Show less", artists);
    select("songs");
    check("Songs discovered", "Show less", songs);
    toggle();
    check("Songs discovered", "See all", songs.slice(0, 5));
    select("artists");
    check("Artists discovered", "Show less", artists);
    toggle();
    check("Artists discovered", "See all", artists.slice(0, 5));
  });
});

test("Discovery uses the correct Portuguese gender for each See all action", () => {
  scope.language = "pt-BR";
  scope.discovery = {
    songs: entries("song", 6),
    artists: entries("artist", 6),
    newMusic: null,
    sources: [],
  };
  withPage(discovery, (all) => {
    const action = () => all("section")[0]!.props.action;
    assert.equal(action().label, "Ver todas");
    act(() => all("tabs")[0]!.props.onSelect("artists"));
    assert.equal(action().label, "Ver todos");
    act(() => action().onPress());
    assert.equal(action().label, "Mostrar menos");
  });
});

test("Discovery shows a single short ranking without tabs or an expansion action", () => {
  for (const [kind, title, count] of [
    ["song", "Songs discovered", 5],
    ["artist", "Artists discovered", 3],
  ] as const) {
    const rows = entries(kind, count);
    scope.discovery = {
      songs: kind === "song" ? rows : [],
      artists: kind === "artist" ? rows : [],
      newMusic: null,
      sources: [],
    };
    withPage(discovery, (all) => {
      assert.equal(all("tabs").length, 0);
      assert.equal(all("section")[0]!.props.title, title);
      assert.equal(all("section")[0]!.props.action, undefined);
      assert.deepEqual(
        all(kind).map(({ props }) => props.entry),
        rows,
      );
      assert.equal(all("empty").length, 0);
    });
  }
});

test("Discovery shows the empty message only after the read and with no sections", () => {
  scope.discovery = undefined;
  withPage(discovery, (all) => assert.equal(all("empty").length, 0));
  scope.discovery = { songs: [], artists: [], newMusic: null, sources: [] };
  withPage(discovery, (all) => {
    assert.equal(all("empty")[0]!.props.title, "Not enough plays in the last 30 days");
    assert.equal(all("tabs").length, 0);
    assert.equal(all("section").length, 0);
  });
  scope.discovery = { songs: [], artists: [], newMusic: null, sources: [{}] };
  withPage(discovery, (all) => {
    assert.equal(all("empty").length, 0);
    assert.equal(all("sources").length, 1);
  });
});
