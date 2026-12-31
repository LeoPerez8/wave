import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactNode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

// The first query in Songs emptied the list for as long as its texts took to read, with loading
// rows over the first songs found (#3358).

const songs = [
  { id: 1, title: "Pearl" },
  { id: 2, title: "Moon" },
  { id: 3, title: "Pearl Two" },
];
const order = { ids: songs.map(({ id }) => id), spine: [], missing: [] };
const texts = new Map(songs.map(({ id, title }) => [id, { title }]));
const app = {
  order,
  /** Whether the texts were asked for, and what of them is in. */
  asked: false,
  texts: null as typeof texts | null,
  state: "loading",
  tell: () => {},
};
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  __findInSongs: app,
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: clearTimeout,
});
const react = JSON.stringify(import.meta.resolve("react"));

const [{ SongsList }] = await loadWithStubs<[typeof import("./SongsList.tsx")]>(
  [import.meta.resolve("./SongsList.tsx")],
  {
    ...nativeStubs(),
    ...stubImports(
      ["./SongsList.tsx", "./FindInPlaylist.tsx", "./findableSongList.ts"].map((path) =>
        import.meta.resolve(path),
      ),
      /^react$|^@wave\/|^\.\/(FindInPlaylist|findableSongList|listJump)$|^@\/search\/SearchField$/,
      {
        "react-native": {
          View: '"view"',
          useWindowDimensions: "() => ({ height: 800, width: 400 })",
        },
        "@/catalog/grid": { CELL: "8", grid: "{ row: 48, margin: 16 }" },
        "@/chrome/chrome": { useChromeInset: "() => 0" },
        "@/localisation/localisation": {
          useLocalisation: '() => ({ language: "en", strings: any })',
        },
        "@/settings/keepFindVisible": { useKeepFindVisible: "() => true" },
        "@/motion/Crossfade": { Crossfade: "({ children }) => children" },
        "@/components/ScanProgressBanner": { ScanProgressBanner: "() => null" },
        "@/components/Text": { Text: '"text"' },
        "@/songs/SongList": { SongList: '"songs"' },
        "@/lib/useListScroll": { useListScroll: "() => ({ listProps: {} })" },
        "@/lib/stepped": {
          runSteps: "steps => ({ pipe: () => steps })",
          namedWork: "() => null",
        },
        "@/selection/useListSelection": { useListSelection: "() => ({ selection: null })" },
        "./runtime": {
          appRuntime: "{ runPromise: async steps => { for (const _ of steps); } }",
        },
        "./songSort": { useSongSort: '() => ({ key: "title", descending: false })' },
        "./sharedQueries": { useLibraryQueryState: "() => globalThis.__findInSongs.state" },
        "./useSpine": { useSpineEntries: "() => ({})" },
        "./SpineHead": { SpineHead: "({ children }) => children" },
        "./TrackList": { ListIntroLayout: '"intro"', songCount: '() => ""' },
        "./LibraryReadFeedback": {
          ReadList: "({ children }) => children",
          LibraryReadNote: '"note"',
        },
        "./pagedSongRows": {
          songIdKey: "String",
          useRowsNearScreen: "() => ({ nearScreen: () => [] })",
        },
      },
    ),
    "./pagedSongs": stubModule(`
      import { useReducer } from ${react};
      const app = globalThis.__findInSongs;
      export const songOrderQueryKey = () => "title";
      export const useSongOrder = () => {
        app.tell = useReducer(n => n + 1, 0)[1];
        return app.order;
      };
      export const useSongFindTexts = wanted => {
        app.asked ||= wanted;
        const [, tell] = useReducer(n => n + 1, 0);
        app.tell = tell;
        return wanted ? app.texts : null;
      };
      const pages = {
        row: () => ({}), rowOf: () => ({}), prepareOrder: (rows, index, ready) => ready(),
      };
      export const useSongPages = () => pages;
      export const usePagedSongs = () => 0;`),
    "@/search/SearchField": stubModule('export const SearchField = "search";'),
  },
);

test("the first query leaves the songs as they were until its results are in", async () => {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(createElement(SongsList));
  });
  /** The Songs list as drawn, with what stands over its rows. */
  const list = () => tree.root.findByType("songs" as never).props;
  const head = () => {
    let drawn!: ReactTestRenderer;
    act(() => {
      drawn = create(createElement("head", null, list()["ListHeaderComponent"] as ReactNode));
    });
    const kinds = ["intro", "note"].filter(
      (kind) => drawn.root.findAllByType(kind as never).length > 0,
    );
    act(() => drawn.unmount());
    return kinds;
  };
  const field = () => tree.root.findByType("search" as never).props;
  try {
    assert.equal(app.asked, false, "opening Songs reads no texts");
    await act(async () => field()["onFocusChange"](true));
    assert.equal(app.asked, true, "the field's focus reads them");

    // Typed faster than they are read.
    await act(async () => field()["onChange"]("pearl"));
    assert.deepEqual(list()["data"], order.ids);
    assert.deepEqual(head(), ["intro"]);

    app.texts = texts;
    app.state = "ready";
    await act(async () => app.tell());
    assert.deepEqual(list()["data"], [1, 3]);
    assert.deepEqual(head(), []);

    // A read that failed says so over the songs.
    app.texts = null;
    app.state = "error";
    await act(async () => field()["onChange"](""));
    await act(async () => field()["onChange"]("pearl"));
    assert.ok(head().includes("note"));
  } finally {
    await act(async () => tree.unmount());
  }
});
