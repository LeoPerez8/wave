import assert from "node:assert/strict";
import { test } from "node:test";
import { createPagedRows, songRowShape } from "@wave/core";
import type { LegendListRef } from "@legendapp/list/react-native";
import { createElement, createRef, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { twoLineRowHeight } from "../catalog/grid.ts";
import { AnimatedLegendList } from "../perf/phoneLegendList.ts";
import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";
import { songsListEntry } from "../songs/songListSources.ts";

// Capture layout callbacks from the compiled screen and list, with Core handling page changes.
interface List {
  data: readonly number[];
  keyExtractor: (id: number, index: number) => string;
  getItemType: (id: number, index: number) => string;
  getFixedItemSize: (id: number, index: number) => number;
  extraData: { extraData: number };
  onLoad: () => void;
}
type Summary = { id: number; hasFile: boolean };
const ids = [7, 9];
const order = {
  ids,
  missing: [9],
  spine: [],
  index: {
    ids,
    positions: new Map(ids.map((id, index) => [id, index] as const)),
    missing: new Set([9]),
  },
};
let play!: (id: number) => void;
let played: unknown[] = [];
let lookup: ((key: string) => number | undefined) | undefined;
let settle!: (rows: readonly Summary[] | null) => void;
const makePages = () =>
  createPagedRows<number, Summary>({
    keyOf: (row) => row.id,
    read: (_, done) => {
      settle = done;
    },
  });
const pages = makePages();
let list!: List;
type TestOrder = Omit<typeof order, "index"> & { index?: typeof order.index };
let open!: (value: TestOrder) => void;
let replacePages!: (value: typeof pages) => void;
let resize!: (scale: number) => void;
let opening!: () => boolean;
let entries = 0;
const turned = (key: string) => (key === "7" ? key : key + "-turned");
const fixture = {
  playTrackIds(...args: unknown[]) {
    played = args;
  },
  capture(props: List) {
    list = props;
    return null;
  },
  entry(...args: Parameters<typeof songsListEntry>) {
    entries++;
    return songsListEntry(...args);
  },
  useSongOrder() {
    const [value, set] = useState<TestOrder | null>(null);
    open = set;
    return value;
  },
  useSongPages() {
    const [value, set] = useState(pages);
    replacePages = set;
    return value;
  },
  usePagedSongs(store: typeof pages, ids: readonly number[]) {
    const version = useSyncExternalStore(store.subscribe, store.revision);
    useLayoutEffect(() => store.setOrder(ids), [store, ids]);
    return version;
  },
  useWindowDimensions() {
    const [fontScale, set] = useState(1);
    resize = set;
    return { height: 800, fontScale };
  },
  motion: (rows: readonly number[]) => ({ rows, turned }),
  rows({
    decorateRow,
    rowLookup,
    onPlay,
  }: {
    onPlay: (id: number) => void;
    rowLookup?: (key: string) => number | undefined;
    decorateRow?: (row: null, id: number) => { props: { opening: boolean } };
  }) {
    play = onPlay;
    lookup = rowLookup;
    if (decorateRow) opening = () => decorateRow(null, 7).props.opening;
    return { model: { shape: songRowShape } };
  },
};
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: () => 1,
  cancelAnimationFrame: () => {},
  songsLayout: fixture,
});

const urls = [
  import.meta.resolve("./SongsList.tsx"),
  import.meta.resolve("../songs/SongList.tsx"),
  import.meta.resolve("./findableSongList.ts"),
] as const;
const [{ SongsList }, { SongList }] = await loadWithStubs<
  [
    typeof import("./SongsList.tsx"),
    typeof import("../songs/SongList.tsx"),
    typeof import("./findableSongList.ts"),
  ]
>(
  urls,
  stubImports(
    urls,
    /^(react|@wave\/core|@\/songs\/SongList|@\/catalog\/grid|\.\/(findableSongList|pagedSongRows|rowChecks|rowInset))$/,
    {
      "@/playback/actions": { playTrackIds: "globalThis.songsLayout.playTrackIds" },
      "./pagedSongs": {
        useSongOrder: "globalThis.songsLayout.useSongOrder",
        useSongPages: "globalThis.songsLayout.useSongPages",
        usePagedSongs: "globalThis.songsLayout.usePagedSongs",
        useSongFindTexts: "() => null",
        songOrderQueryKey: '() => "title"',
      },
      "./songSort": { useSongSort: '() => ({ key: "title", descending: false })' },
      "./LibraryReadFeedback": {
        LibraryReadFeedback: "() => null",
        ReadList: "({ children }) => children",
      },
      "./FindInPlaylist": {
        useFindInLegendList: '(_, shown) => ({ shown, query: "", found: null })',
        FindFrame: "({ children }) => children",
      },
      "@/selection/useListSelection": { useListSelection: "() => ({ selection: null })" },
      "@/selection/useDragSelect": { useDragSelect: "() => undefined" },
      "@/lib/useListScroll": { useListScroll: "() => ({ listProps: {} })" },
      "@/songs/songListSources": { songsListEntry: "globalThis.songsLayout.entry" },
      "./useSpine": { useSpineEntries: "() => undefined" },
      "./useRowMotion": { useRowMotion: "globalThis.songsLayout.motion" },
      "./useSongRows": { useSongRows: "globalThis.songsLayout.rows" },
      "./stagedRows": { useStagedRows: "(data) => data" },
      "./miniPlayerClearance": { useMiniPlayerClearance: "() => ({})" },
      "@/catalog/ListSpine": { ListSpine: "() => null" },
      "react-native": {
        View: '"view"',
        useWindowDimensions: "globalThis.songsLayout.useWindowDimensions",
      },
      "@legendapp/list/reanimated": { AnimatedLegendList: "globalThis.songsLayout.capture" },
      "@legendapp/list/react-native": { LegendList: "globalThis.songsLayout.capture" },
    },
  ),
  { compiled: true },
);

test("Songs keeps its keys and sizes while live summaries change pools without building entries", () => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(SongsList));
  });
  try {
    // A pending order at mount makes onLoad change opening, even on a fast memory hit.
    act(() => open(order));
    const { keyExtractor, getItemType } = list;
    assert.equal(list.data, order.ids);
    play(9);
    assert.equal(played[0], order.ids);
    assert.equal(played[1], order.index.missing);
    assert.equal(played[2], 1);
    const { waveViewport, waveEpoch } = keyExtractor as typeof keyExtractor & {
      waveEpoch: typeof turned;
      waveViewport: { get: (key: string) => number | undefined };
    };
    assert.equal(waveEpoch, turned);
    assert.equal(waveViewport.get("7"), 0);
    assert.equal(waveViewport.get("9-turned"), 1);
    assert.equal(waveViewport.get("9"), undefined);
    assert.equal(waveViewport.get("07"), undefined);
    assert.equal(lookup?.("7"), 7);
    assert.equal(lookup?.("9"), 9);
    for (const key of ["07", "7 ", "7-turned", "9-turned", "11"]) {
      assert.equal(lookup?.(key), undefined);
    }
    assert.equal("hasSummary" in list, false);
    const check = (type: string, revision: number) => {
      assert.equal(list.extraData.extraData, revision);
      assert.equal(list.keyExtractor, keyExtractor);
      entries = 0;
      for (const [index, id] of order.ids.entries()) {
        assert.equal(list.keyExtractor(id, index), turned(String(id)));
        assert.equal(list.getFixedItemSize(id, index), twoLineRowHeight(1));
        assert.equal(list.getItemType(id, index), type);
        assert.equal(getItemType(id, index), type);
      }
      assert.equal(entries, 0, "layout must not build song entries");
    };
    check("loadingRow", 0);
    assert.equal(opening(), true);
    act(() => list.onLoad());
    assert.equal(opening(), false);
    check("loadingRow", 0);
    act(() => settle(null));
    check("loadingRow", 1);
    const rows = [
      { id: 7, hasFile: true },
      { id: 9, hasFile: false },
    ];
    act(() => {
      pages.view(0, 2);
      settle(rows);
    });
    check("librarySong", 2);
    // The first order change keeps the leaving rows. The next drops them.
    pages.setOrder([]);
    pages.setOrder([]);
    pages.setOrder(order.ids);
    check("loadingRow", 2);
    act(() => settle(rows));
    check("librarySong", 3);
    act(() => resize(1.75));
    const resized = list.keyExtractor as typeof keyExtractor & {
      waveHeight: number;
      waveEpoch: typeof turned;
    };
    assert.equal(resized.waveHeight, twoLineRowHeight(1.75));
    assert.equal(resized.waveEpoch, waveEpoch);
    assert.equal(list.getFixedItemSize(9, 1), twoLineRowHeight(1.75));
    act(() => replacePages(makePages()));
    assert.equal(list.getItemType(7, 0), "loadingRow");
    act(() => settle([rows[1]!]));
    assert.equal(list.getItemType(7, 0), "loadingRow");
    assert.equal(list.getItemType(9, 1), "librarySong");
    assert.equal(list.getFixedItemSize(7, 0), twoLineRowHeight(1.75));
  } finally {
    act(() => tree.unmount());
  }
});

test("compiled Songs drops and restores both viewport lookups on the same IDs", () => {
  let owner = 0;
  const indexed = (revision: number) => {
    class Positions extends Map<number, number> {
      override get(id: number) {
        owner = revision;
        return super.get(id);
      }
    }
    return { ...order, index: { ...order.index, positions: new Positions(order.index.positions) } };
  };
  const ref = createRef<LegendListRef>();
  const drawn = () =>
    createElement(AnimatedLegendList<number>, {
      ref,
      data: ids,
      keyExtractor: list.keyExtractor,
      getFixedItemSize: () => 56,
      estimatedItemSize: 56,
      recycleItems: true,
      renderItem: () => null,
    });
  let screen!: ReactTestRenderer;
  let engine!: ReactTestRenderer;
  act(() => {
    screen = create(createElement(SongsList));
  });
  act(() => open(indexed(1)));
  act(() => {
    engine = create(drawn());
  });
  const check = (revision: number) => {
    const state = ref.current!.getState();
    owner = 0;
    assert.equal(state.positionByKey("9-turned"), 56);
    assert.equal(owner, revision);
    owner = 0;
    assert.equal(state.indexByKey("9-turned"), 1);
    assert.equal(owner, revision);
  };
  const published = () =>
    list.keyExtractor as List["keyExtractor"] & {
      waveViewport?: { get(key: string): number | undefined };
    };
  try {
    check(1);
    const first = published();
    const original = first.waveViewport;
    act(() => open({ ids, missing: order.missing, spine: order.spine }));
    act(() => engine.update(drawn()));
    check(0);
    const fallback = published();
    assert.notEqual(fallback, first);
    assert.equal(fallback.waveViewport, undefined);
    act(() => open(indexed(2)));
    act(() => engine.update(drawn()));
    check(2);
    assert.notEqual(published(), fallback);
    assert.equal(fallback.waveViewport, undefined);
    assert.equal(first.waveViewport, original);
    assert.equal(first.waveViewport?.get("9-turned"), 1);
    assert.equal(owner, 1);
  } finally {
    act(() => engine.unmount());
    act(() => screen.unmount());
  }
});

test("a mixed list keeps its custom slot outside the song turn", () => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      createElement(SongList<number>, {
        data: [9, 11],
        context: { kind: "songs", id: null },
        motion: { query: "" },
        keyExtractor: String,
        song: (id) => (id === 9 ? null : songsListEntry(id, undefined)),
        slotType: () => "notice",
        slotSize: () => 91,
        onMenu: () => {},
        onPlay: () => {},
      }),
    );
  });
  try {
    assert.equal(list.keyExtractor(9, 0), "9");
    assert.equal(list.getItemType(9, 0), "slot:notice");
    assert.equal(list.getFixedItemSize(9, 0), 91);
    assert.equal(list.keyExtractor(11, 1), turned("11"));
    assert.equal(list.getItemType(11, 1), "loadingRow");
    assert.equal(list.getFixedItemSize(11, 1), twoLineRowHeight(1));
  } finally {
    act(() => tree.unmount());
  }
});
