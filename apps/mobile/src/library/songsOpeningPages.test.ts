import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useEffect, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { SongSummary } from "@wave/client";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

const order = { ids: [7], missing: [], spine: [] };
const known: SongSummary[] = [
  {
    id: 7,
    title: "First",
    artist: "Artist",
    durationMs: 1000,
    thumbPath: null,
    hasFile: true,
    explicit: "unknown",
    albumId: 2,
    artistId: 3,
    fixable: false,
  },
];

function visitState() {
  let resolve!: (rows: SongSummary[] | null) => void;
  const pending = new Promise<SongSummary[] | null>((done) => {
    resolve = done;
  });
  return {
    pending,
    resolve,
    delayed: false,
    reads: [] as number[][],
    databaseReads: 0,
    firstPassive: [] as (number | undefined)[],
    read: undefined as undefined | ((id: number) => SongSummary | undefined),
    commits: [] as { ready: boolean; stored: number | undefined }[],
    marks: [] as string[][],
    frames: new Map<number, () => void>(),
  };
}

let visit = visitState();
let nextFrame = 0;
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (run: () => void) => {
    visit.frames.set(++nextFrame, run);
    return nextFrame;
  },
  cancelAnimationFrame: (id: number) => visit.frames.delete(id),
  openingPage: {
    order,
    memory(ids: number[]) {
      visit.reads.push([...ids]);
      return visit.delayed ? null : known;
    },
    database() {
      visit.databaseReads++;
      return visit.pending;
    },
    // Keep the committed list's real source callback. Reading it later observes
    // held rows without causing another render or subscribing to the store.
    List({ song }: { song: (id: number) => SongSummary | undefined }) {
      useLayoutEffect(() => {
        visit.read = song;
      });
      // A child passive effect runs after layout, before its parent's passive effects.
      useEffect(() => {
        visit.firstPassive.push(song(7)?.id);
      }, [song]);
      return null;
    },
    useContent(ready: boolean) {
      useLayoutEffect(() => {
        visit.commits.push({ ready, stored: visit.read?.(7)?.id });
      });
    },
    mark(...args: string[]) {
      if (args[0] === "songs.rows") visit.marks.push(args);
    },
  },
});

const urls = [
  import.meta.resolve("./SongsList.tsx"),
  import.meta.resolve("./pagedSongs.ts"),
] as const;
const [{ SongsList }, { useSongPages, usePagedSongs }] = await loadWithStubs<
  readonly [typeof import("./SongsList.tsx"), typeof import("./pagedSongs.ts")]
>(
  urls,
  stubImports(urls, /^react$|^@wave\/|^\.\/pagedSongs$/, {
    "./sharedQueries": {
      libraryQuery: "(key) => key",
      useLibraryQuery:
        "(key) => key?.startsWith('songOrder:') ? globalThis.openingPage.order : null",
    },
    "./LibraryStore": { LibraryStore: "({ use: () => ({ pipe: () => null }) })" },
    "./runtime": { appRuntime: "({ runPromise: globalThis.openingPage.database })" },
    "./libraryMemory": { songSummariesInMemory: "globalThis.openingPage.memory" },
    "@/lib/screenSight": { useSightedStore: "() => null" },
    "@/lib/screenTiming": { useScreenContent: "globalThis.openingPage.useContent" },
    "@/perf/perf": { perfMark: "globalThis.openingPage.mark" },
    "@/songs/SongList": { SongList: "globalThis.openingPage.List" },
    "@/songs/songListSources": { songsListEntry: "(_id, row) => row" },
    "./hooks": { useScanStatus: '() => "scanning"' },
    "./songSort": { useSongSort: '() => ({ key: "title", descending: false })' },
    "./LibraryReadFeedback": { ReadList: "({ children }) => children" },
    "./FindInPlaylist": {
      useFindInLegendList: '(_list, ids) => ({ shown: ids, query: "", found: null })',
      FindFrame: "({ children }) => children",
    },
    "@/selection/useListSelection": { useListSelection: "() => ({ selection: null })" },
    "react-native": { View: '"view"' },
    "@/components/EmptyState": { EmptyState: "() => null" },
    "@/components/ScanProgressBanner": { ScanProgressBanner: "() => null" },
  }),
  { compiled: true },
);

function mount(Component: typeof SongsList | typeof KnownPage) {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(Component));
  });
  return () => {
    act(() => tree.unmount());
  };
}

function frame() {
  const pending = [...visit.frames.values()];
  visit.frames.clear();
  act(() => {
    for (const run of pending) run();
  });
}

function opening() {
  const stored = visit.read?.(7)?.id;
  // The empty-order hook also commits false on a nonempty Songs screen.
  const committed = visit.commits.some((entry) => entry.ready);
  const before = visit.marks.slice();
  frame();
  const next = visit.marks.slice();
  frame();
  return { stored, committed, before, next, later: visit.marks.slice() };
}

const mark = ["songs.rows", "page"];
const expected = { stored: 7, committed: true, before: [], next: [mark], later: [mark] };

test("Songs commits its first in-memory page and reports it on the next frame", () => {
  visit = visitState();
  const leave = mount(SongsList);
  try {
    assert.deepEqual(visit.reads, [[7]]);
    assert.equal(visit.databaseReads, 0);
    const observed = { ...opening(), atFirstPassive: visit.firstPassive[0] };
    assert.deepEqual(
      observed,
      { ...expected, atFirstPassive: 7 },
      JSON.stringify({ observed, commits: visit.commits }),
    );
  } finally {
    leave();
  }
});

test("Songs cancels a pending marker on exit and marks once per completed visit", () => {
  visit = visitState();
  const cancel = mount(SongsList);
  cancel();
  frame();
  assert.deepEqual(visit.marks, []);
  for (let i = 0; i < 2; i++) {
    const leave = mount(SongsList);
    frame();
    frame();
    leave();
  }
  assert.deepEqual(visit.marks, [mark, mark]);
  assert.deepEqual(visit.reads, [[7], [7], [7]]);
  assert.equal(visit.databaseReads, 0);
});

for (const [result, rows] of [
  ["first song", known],
  ["failed read", null],
  ["missing first song", []],
] as const) {
  test(`Songs waits for a deferred page and checks the first row: ${result}`, async () => {
    visit = visitState();
    visit.delayed = true;
    const leave = mount(SongsList);
    try {
      assert.deepEqual(visit.reads, [[7]]);
      assert.deepEqual(visit.firstPassive, [undefined]);
      const waiting = { stored: undefined, committed: false, before: [], next: [], later: [] };
      assert.deepEqual(opening(), waiting);
      await act(async () => {
        await new Promise<void>((done) => setTimeout(done, 0));
        assert.equal(visit.databaseReads, 1);
        visit.resolve(rows === null ? null : [...rows]);
        await visit.pending;
      });
      assert.deepEqual(opening(), rows === known ? expected : waiting);
    } finally {
      leave();
    }
  });
}

// GenreSongList supplies known summaries. Songs itself never passes this argument.
function KnownPage() {
  const pages = useSongPages();
  const version = usePagedSongs(pages, order.ids, known);
  const first = pages.row(0)?.id;
  useLayoutEffect(() => {
    visit.read = pages.rowOf;
    visit.commits.push({ ready: first === 7, stored: pages.rowOf(7)?.id });
  }, [pages, first, version]);
  return null;
}

test("a known first page reaches a committed reader without a fallback read", () => {
  visit = visitState();
  const leave = mount(KnownPage);
  try {
    assert.deepEqual(visit.reads, []);
    assert.equal(visit.databaseReads, 0);
    assert.deepEqual(
      { stored: visit.read?.(7)?.id, committed: visit.commits.some((entry) => entry.ready) },
      { stored: 7, committed: true },
    );
  } finally {
    leave();
  }
});
