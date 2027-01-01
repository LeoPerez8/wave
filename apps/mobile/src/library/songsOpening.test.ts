import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useSyncExternalStore } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

const rows = new Set<number>();
const order = { ids: [7, 9, 11, 13], missing: [], spine: [] };
const marks: string[][] = [];
const frames = new Map<number, () => void>();
let nextFrame = 0;
let notify = () => {};
const subscribe = (listener: () => void) => {
  notify = listener;
  return () => {
    notify = () => {};
  };
};
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (run: () => void) => {
    frames.set(++nextFrame, run);
    return nextFrame;
  },
  cancelAnimationFrame: (id: number) => frames.delete(id),
  songsOpening: {
    order,
    marks,
    // Arrivals change the snapshot while the pages and order keep their identity.
    pages: {
      rowOf: (id: number) => (rows.has(id) ? { id } : undefined),
      row: () => (rows.has(9) ? { id: 9 } : undefined),
    },
    usePagedSongs: () => useSyncExternalStore(subscribe, () => rows.size),
  },
});

const url = import.meta.resolve("./SongsList.tsx");
const [{ SongsList }] = await loadWithStubs<[typeof import("./SongsList.tsx")]>(
  [url],
  stubImports([url], /^react$|^@wave\//, {
    "./pagedSongs": {
      useSongOrder: "() => globalThis.songsOpening.order",
      useSongPages: "() => globalThis.songsOpening.pages",
      usePagedSongs: "globalThis.songsOpening.usePagedSongs",
    },
    "./hooks": { useScanStatus: '() => "scanning"' },
    "./songSort": { useSongSort: '() => ({ key: "title", descending: false })' },
    "./LibraryReadFeedback": { ReadList: "({ children }) => children" },
    "./FindInPlaylist": {
      // Find can put a different song at the top of the visible list.
      useFindInLegendList: '() => ({ shown: [9], query: "moon", found: [9] })',
      FindFrame: "() => null",
    },
    "@/selection/useListSelection": { useListSelection: "() => ({ selection: null })" },
    "@/perf/perf": { perfMark: "(...args) => globalThis.songsOpening.marks.push(args)" },
    "react-native": { View: '"view"' },
    "@/components/EmptyState": { EmptyState: "() => null" },
    "@/components/ScanProgressBanner": { ScanProgressBanner: "() => null" },
  }),
  { compiled: true },
);

const visit = () => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(SongsList));
  });
  return () => act(() => tree.unmount());
};
const arrive = (id: number) => {
  rows.add(id);
  act(notify);
};
const frame = () => {
  const pending = [...frames.values()];
  frames.clear();
  for (const run of pending) run();
};

test("compiled Songs reports the first song on the next frame once per visit", () => {
  const mark = ["songs.rows", "page"];
  const leave = visit();
  frame();
  arrive(9);
  frame();
  assert.deepEqual(marks, []);
  arrive(7);
  arrive(11);
  assert.deepEqual(marks, []);
  frame();
  assert.deepEqual(marks, [mark]);
  arrive(13);
  frame();
  assert.deepEqual(marks, [mark]);
  leave();

  const cancel = visit();
  cancel();
  frame();
  assert.deepEqual(marks, [mark], "leaving cancels the pending frame");

  const back = visit();
  assert.deepEqual(marks, [mark]);
  frame();
  assert.deepEqual(marks, [mark, mark], "the first song was already loaded");
  back();

  order.ids = [];
  const empty = visit();
  frame();
  assert.deepEqual(marks, [mark, mark]);
  empty();
});
