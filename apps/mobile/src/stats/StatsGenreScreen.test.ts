import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  countingReanimated,
  loadWithStubs,
  stubImports,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const scope = { page: undefined as unknown, played: [] as unknown[] };
Object.assign(globalThis, { __genrePage: scope });

const MODULES = [import.meta.resolve("./StatsGenreScreen.tsx")];
const [{ StatsGenreScreen }] = await loadWithStubs<[typeof import("./StatsGenreScreen.tsx")]>(
  MODULES as never,
  {
    ...stubImports(
      [...MODULES, import.meta.resolve("./StatsViews.tsx")],
      /^(?:react|react-native-reanimated|@wave\/core|@\/motion\/motionDuration|@\/motion\/MotionSlot|@\/motion\/sceneStep|\.\/StatsViews)$/,
      {
        "@/chrome/chrome": { useChromeInset: "()=>0" },
        "@/lib/useListScroll": { useListScroll: "()=>({listProps:{}})" },
        "@/lib/usePositions": { usePositions: "()=>new Map()" },
        "@/songs/mixedSongs": { mixedSongEntry: "(_item, state) => ({ state })" },
        "./rankingSelection": { selectableArtists: "()=>[]" },
        "@/selection/useListSelection": { useListSelection: "()=>({end:()=>{}})" },
        "react-native": { View: `"view"` },
        "@/components/textVariants": { FOOTNOTE_SIZE: "13" },
        "@/motion/FlightLayer": {
          FlightEnd: `"flightEnd"`,
          useFlightProgress: "() => ({ get: () => 1 })",
        },
        "@/motion/flightScene": { FlightStage: `"flightStage"` },
        "@/motion/pageFlight": { usePageFlight: `() => ""` },
        "@/catalog/grid": { CELL: "8", grid: "{ margin: 24 }" },
        "@/catalog/PlayShuffle": { PlayShuffle: `"playShuffle"` },
        "@/catalog/Skeletons": { PlayShuffleSkeleton: `"playShuffleSkeleton"` },
        "@/components/ScreenHeader": { ScreenHeader: `"header"` },
        "@/components/SegmentedControl": { SegmentedControl: `"tabs"` },
        "@/components/Text": { Text: `"text"` },
        "@/lib/screenTiming": { useScreenContent: `() => {}` },
        "@/localisation/localisation": {
          useLocalisation: `await (async () => {
        const { catalogueOf } = await import(${JSON.stringify(import.meta.resolve("@wave/core"))});
        const localisation = { language: "en", strings: catalogueOf("en") };
        return () => localisation;
      })()`,
        },
        "@/pageGradient/PageGradient": { PageTopGradient: `"gradient"` },
        "@/playback/snapshotSongs": {
          playRankedSongs: `(songs, at, context, options) =>
        globalThis.__genrePage.played.push([songs, options.shuffle])`,
        },
        "./hooks": {
          useStatsGenre: `() => globalThis.__genrePage.page`,
          useStatsGenres: `() => [{ family: { key: "rock", name: "Rock" }, share: 0.5 }]`,
        },
      },
    ),
    "react-native-reanimated": countingReanimated,
    "@/songs/SongList": stubModule(`
    import {createElement} from "${import.meta.resolve("react")}";
    export const SongList = ({ListHeaderComponent,data,song})=>createElement("list",{data,song},ListHeaderComponent), SongPreview="preview";`),
  },
);

test("Play and Shuffle hold their place until the genre's songs are read, then play them", () => {
  const screen = () =>
    createElement(StatsGenreScreen, { route: { family: "rock", period: "month" } });
  let tree: ReactTestRenderer | undefined;
  try {
    act(() => {
      tree = create(screen());
    });
    assert.equal(tree!.root.findAllByType("playShuffle" as never).length, 0);
    assert.equal(tree!.root.findAllByType("playShuffleSkeleton" as never).length, 1);

    const family = { key: "rock", name: "Rock" };
    scope.page = {
      family,
      share: 0.5,
      songs: [{ item: "a song", countedPlays: 6 }],
      artists: [{ item: "artist" }],
    };
    act(() => tree!.update(screen()));
    assert.equal(tree!.root.findAllByType("playShuffleSkeleton" as never).length, 0);
    const buttons = tree!.root.findByType("playShuffle" as never);
    act(() => {
      buttons.props.onPlay();
      buttons.props.onShuffle();
    });
    assert.deepEqual(scope.played, [
      [["a song"], false],
      [["a song"], true],
    ]);
    const tabs = tree!.root.findByType("tabs" as never);
    const list = tree!.root.findByType("list" as never);
    assert.deepEqual(list.props.song(list.props.data[0]).state, {
      leading: { kind: "rankedCover", number: 1 },
      countedPlays: 6,
    });
    for (const tab of ["artists", "songs", "artists"]) {
      act(() => tabs.props.onSelect(tab));
      assert.equal(tree!.root.findByType("tabs" as never) === tabs, true);
      assert.equal(tree!.root.findByType("list" as never) === list, true);
      assert.equal(list.props.data[0].item, tab === "artists" ? "artist" : "a song");
      assert.equal(
        tree!.root.findAllByType("playShuffle" as never).length,
        tab === "songs" ? 1 : 0,
      );
    }
    assert.equal(scope.played.length, 2);
  } finally {
    act(() => tree?.unmount());
  }
});
