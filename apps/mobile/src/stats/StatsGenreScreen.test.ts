import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const scope = { page: undefined as unknown, played: [] as unknown[] };
Object.assign(globalThis, { __genrePage: scope });

const MODULES = [import.meta.resolve("./StatsGenreScreen.tsx")];
const [{ StatsGenreScreen }] = await loadWithStubs<[typeof import("./StatsGenreScreen.tsx")]>(
  MODULES as never,
  stubImports(MODULES, /^(?:react|@wave\/core)$/, {
    "react-native": { View: `"view"` },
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
    "./StatsViews": {
      RankedSongList: `({ header }) => header`,
      RankedArtistList: `({ header }) => header`,
      statsGenreContext: `() => ({})`,
    },
  }),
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
    scope.page = { family, share: 0.5, songs: [{ item: "a song" }], artists: [] };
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
  } finally {
    act(() => tree?.unmount());
  }
});
