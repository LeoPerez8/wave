import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createElement, createRef, useLayoutEffect, type ComponentType } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { LegendListRef } from "@legendapp/list/react-native";

import { AnimatedLegendList, laidOut, native } from "../perf/phoneLegendList.ts";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import { jumpWithRows } from "./listJump.ts";

// Typed after a jump on the side index, Find showed its results from the middle, with rows of the
// old place among them (#3358).

const [{ useFindInLegendList }] = await loadWithStubs<[typeof import("./FindInPlaylist.tsx")]>(
  [import.meta.resolve("./FindInPlaylist.tsx")],
  {
    ...nativeStubs(),
    "react-native": stubModule('export const View="view", useWindowDimensions=()=>({height:800});'),
    "@/catalog/grid": stubModule("export const CELL=8,grid={row:48};"),
    "@/components/Text": stubModule('export const Text="text";'),
    "@/settings/keepFindVisible": stubModule("export const useKeepFindVisible=()=>true;"),
    "@/localisation/localisation": stubModule(
      'export const useLocalisation=()=>({language:"en"});',
    ),
    "@/search/SearchField": stubModule('export const SearchField="search";'),
    "@/lib/backgroundWork": stubModule("export const freeTurnEffect=null;"),
    "@/lib/stepped": stubModule(
      "export const runSteps=steps=>({pipe:()=>steps}),namedWork=()=>null;",
    ),
    "./runtime": stubModule(
      "export const appRuntime={runPromise:async steps=>{ for(const _ of steps); }};",
    ),
  },
);

const ROW = 56;
const SCREEN = 800;
const songs = Array.from(
  { length: 2_600 },
  (_, at) => `song ${at % 2 === 0 ? "even" : "odd"} ${at}`,
);
const describe = (title: string) => ({ title });
const List = AnimatedLegendList as unknown as ComponentType<Record<string, unknown>>;
type Find = ReturnType<typeof useFindInLegendList<string>>;

const open = async (t: TestContext, indexing: "atOnce" | "inTurns", inTab = false) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  laidOut.row = ROW;
  const list = createRef<LegendListRef>();
  let find!: Find;
  const keep = (now: Find) => {
    find = now;
  };
  let tree: ReactTestRenderer | undefined;
  let shown = 0;
  const moves: number[] = [];
  native.scrollTo = ({ y }) => void moves.push(y);
  /** Each cell in the list: its song, its place, and whether it would slide there. */
  const cells = () =>
    (tree?.root.findAll(({ type }) => String(type) === "cell") ?? []).flatMap((cell) => {
      const song = cell.findAll(({ type }) => String(type) === "song")[0];
      const { top } = Object.assign({}, ...[cell.props["style"]].flat(9).filter(Boolean));
      return song === undefined
        ? []
        : [{ name: String(song.props["name"]), top, slides: cell.props["layout"] !== undefined }];
    });
  function Page() {
    const now = useFindInLegendList(list, songs, describe, true, inTab, false, indexing);
    useLayoutEffect(() => keep(now));
    return createElement(List, {
      ref: list,
      data: now.shown,
      keyExtractor: (song: string) => song,
      renderItem: ({ item }: { item: string }) => createElement("song", { name: item }),
      getFixedItemSize: () => ROW,
      estimatedItemSize: ROW,
      estimatedListSize: { width: 400, height: SCREEN },
      maintainVisibleContentPosition: false,
      recycleItems: true,
      itemLayoutAnimation: () => ({ initialValues: {}, animations: {} }),
    });
  }
  const pass = async (ms: number) => {
    for (let left = ms; left > 0; left -= 10) {
      await act(async () => t.mock.timers.tick(10));
      if (moves.length === 0) continue;
      shown = moves.splice(0).at(-1)!;
      act(() =>
        tree!.root
          .find(({ type }) => String(type) === "scroll")
          .props["onScroll"]({
            nativeEvent: {
              contentOffset: { x: 0, y: shown },
              contentSize: { width: 400, height: find.shown.length * ROW },
              layoutMeasurement: { width: 400, height: SCREEN },
            },
          }),
      );
    }
  };
  act(() => {
    tree = create(createElement(Page));
  });
  await pass(200);
  return {
    pass,
    find: () => find,
    shown: () => shown,
    jump: async (index: number) => {
      await act(async () => jumpWithRows(list.current!, index));
      await pass(1_500);
    },
    type: async (words: string) => {
      await act(async () => find.onChange(words));
    },
    /** The songs drawn where the screen stands, from its first place down. */
    inSight: () => {
      const at = new Map(cells().map(({ top, name }) => [top, name]));
      return Array.from({ length: Math.floor(SCREEN / ROW) }, (_, row) =>
        at.get(shown + row * ROW),
      );
    },
    cells,
    end: () => {
      act(() => tree?.unmount());
      native.scrollTo = () => {};
      laidOut.row = 800;
    },
  };
};

const screenOf = (from: readonly string[], at = 0) => from.slice(at, at + Math.floor(SCREEN / ROW));
const odd = songs.filter((song) => song.includes("odd"));

for (const indexing of ["atOnce", "inTurns"] as const)
  test(`results start at the first one after a jump, and clearing goes back (${indexing})`, async (t) => {
    const page = await open(t, indexing);
    try {
      await page.jump(1_000);
      assert.equal(page.shown(), 1_000 * ROW);
      await page.type("odd");
      assert.deepEqual(page.find().shown, odd);
      const top = page.cells().filter(({ top }) => top < SCREEN);
      assert.ok(top.length > 0, "the first results are drawn before the scroll moves");
      assert.ok(
        page.cells().every(({ slides }) => !slides),
        "no row slides in from the old place",
      );
      await page.pass(50);
      assert.equal(page.shown(), 0);
      assert.deepEqual(page.inSight(), screenOf(odd));

      // Another word, from deep in the results, starts at their first one too.
      await page.jump(500);
      await page.type("odd 1");
      await page.pass(50);
      assert.equal(page.shown(), 0);
      assert.deepEqual(page.inSight(), screenOf(odd.filter((song) => song.includes("odd 1"))));

      await page.type("");
      await page.pass(50);
      assert.equal(page.shown(), 1_000 * ROW);
      assert.deepEqual(page.inSight(), screenOf(songs, 1_000));
    } finally {
      page.end();
    }
  });

test("a query typed at the top moves nothing, and its rows still slide", async (t) => {
  const page = await open(t, "atOnce");
  try {
    await page.type("odd");
    assert.ok(page.cells().every(({ slides }) => slides));
    await page.pass(50);
    assert.equal(page.shown(), 0);
    assert.deepEqual(page.inSight(), screenOf(odd));
  } finally {
    page.end();
  }
});

test("a field in a tab leaves the list where it stands", async (t) => {
  const page = await open(t, "atOnce", true);
  try {
    await page.jump(1_000);
    await page.type("odd");
    await page.pass(50);
    assert.equal(page.shown(), 1_000 * ROW);
  } finally {
    page.end();
  }
});
