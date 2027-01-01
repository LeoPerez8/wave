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
  /** The genre's whole order, null when its read failed. */
  whole: order as typeof order | null,
  retried: [] as string[],
  tell: () => {},
};
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  __findInSongs: app,
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: clearTimeout,
});
const react = JSON.stringify(import.meta.resolve("react"));

const [{ SongsList }, { GenreSongList }] = await loadWithStubs<
  [typeof import("./SongsList.tsx"), typeof import("./GenreSongList.tsx")]
>([import.meta.resolve("./SongsList.tsx"), import.meta.resolve("./GenreSongList.tsx")], {
  ...nativeStubs(),
  ...stubImports(
    ["./SongsList.tsx", "./GenreSongList.tsx", "./FindInPlaylist.tsx", "./findableSongList.ts"].map(
      (path) => import.meta.resolve(path),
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
      "./sharedQueries": {
        useLibraryQueryState: "() => globalThis.__findInSongs.state",
        libraryQuery: "key => ({ key })",
        useLibraryQuery: "query => query && globalThis.__findInSongs.texts",
        retryLibraryQuery: "key => globalThis.__findInSongs.retried.push(key)",
      },
      "./genreOrder": {
        createGenreOrderActions: "() => ({ open() {}, show() {} })",
        createGenreOrderLoad: `() => ({
            current: () => globalThis.__findInSongs.whole,
            whole: async () => globalThis.__findInSongs.whole,
            subscribe: () => () => {},
            inBackground() {},
            dispose() {},
            disposed: () => false,
          })`,
      },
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
});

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
  } finally {
    await act(async () => tree.unmount());
  }
});

const genre = { id: 7, trackCount: 3 };
const opening = { genre, revision: 1, order, songs: [] };
const LISTS = {
  Songs: () => createElement(SongsList),
  "a genre": () =>
    createElement(GenreSongList, {
      genre,
      opening,
      sort: { key: "title", descending: false },
    } as never),
};

for (const [name, screen] of Object.entries(LISTS))
  test(`a failed read shows its note over ${name}, wherever the list stands`, async () => {
    Object.assign(app, { texts: null, state: "loading", whole: order, retried: [] });
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(screen());
    });
    // The list draws its own head, so a note found here is outside what scrolls.
    const notes = () => tree.root.findAllByType("note" as never).map(({ props }) => props);
    const states = () => notes().map((props) => props["state"]);
    const type = (words: string) =>
      act(async () => tree.root.findByType("search" as never).props["onChange"](words));
    const rows = () => tree.root.findByType("songs" as never).props["data"];
    try {
      assert.deepEqual(states(), ["ready"], "there from the start, so it can fade in");
      await type("pearl");
      assert.deepEqual(states(), ["ready"], "still reading");
      app.state = "error";
      await type("pearl t");
      assert.deepEqual(states(), ["error"]);
      assert.deepEqual(rows(), order.ids);
      await type("");
      assert.deepEqual(states(), ["ready"], "nothing typed, nothing to say");
    } finally {
      await act(async () => tree.unmount());
    }
  });

test("a genre whose order can't be read says so there too, and Try Again reads it", async () => {
  Object.assign(app, { texts, state: "ready", whole: null, retried: [] });
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(LISTS["a genre"]());
  });
  const note = () => tree.root.findByType("note" as never).props;
  try {
    await act(async () => tree.root.findByType("search" as never).props["onChange"]("pearl"));
    assert.equal(note()["state"], "error");
    app.whole = order;
    await act(async () => note()["onRetry"]());
    assert.equal(note()["state"], "ready");
    assert.deepEqual(app.retried, [], "the texts were in");
  } finally {
    await act(async () => tree.unmount());
  }
});
