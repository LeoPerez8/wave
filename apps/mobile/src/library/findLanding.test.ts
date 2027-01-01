import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createElement, createRef, Profiler, useLayoutEffect, type ComponentType } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { LegendListRef } from "@legendapp/list/react-native";

import { AnimatedLegendList, laidOut, native } from "../perf/phoneLegendList.ts";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import { jumpWithRows } from "./listJump.ts";

// Typed after a jump on the side index, Find showed its results from the middle, with rows of the
// old place among them, then an empty list for as long as they took to be drawn, and the top of
// the list on the way back (#3358).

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
/** The list's head, as tall as the phone measures it. */
const HEAD = ROW;
const FITS = Math.floor(SCREEN / ROW);
const LAG = 40;
/** How long Legend List makes the view Android keeps its scroll steady on. */
const ANCHOR = 1e7;
const songs = Array.from(
  { length: 2_600 },
  (_, at) => `song ${at % 2 === 0 ? "even" : "odd"} ${at}`,
);
const describe = (title: string) => ({ title });
const List = AnimatedLegendList as unknown as ComponentType<Record<string, unknown>>;
type Find = ReturnType<typeof useFindInLegendList<string>>;

type Prepare = (rows: readonly string[], index: number, ready: () => void) => void;

/** What stands on screen: the list's head and the songs under it. */
interface Sight {
  readonly head: string;
  readonly rows: readonly (string | undefined)[];
}

/**
 * Opens the list on a phone that shows each commit as it is made, as Android does while anything
 * animates on the UI thread, and that scrolls [LAG] ms after it is told.
 */
const open = async (
  t: TestContext,
  indexing: "atOnce" | "inTurns",
  {
    inTab = false,
    keepsPlace = false,
    prepare,
  }: { inTab?: boolean; keepsPlace?: boolean; prepare?: Prepare } = {},
) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  laidOut.row = ROW;
  const list = createRef<LegendListRef>();
  let find!: Find;
  const keep = (now: Find) => {
    find = now;
  };
  let tree: ReactTestRenderer | undefined;
  /** Where Android shows the list, where its anchor stands, and what the list has yet to hear. */
  let shown = 0;
  let anchor = 0;
  let heard = 0;
  let sent: { y: number; at: number }[] = [];
  let seen: Sight[] = [];
  native.scrollTo = ({ y }) => void sent.push({ y, at: Date.now() + LAG });
  const styleOf = (props: Record<string, unknown>): Record<string, unknown> =>
    Object.assign({}, ...[props["style"]].flat(9).filter(Boolean));
  /** Each cell in the list: its song, its place, and whether it would slide there. */
  const cells = () =>
    (tree?.root.findAll(({ type }) => String(type) === "cell") ?? []).flatMap((cell) => {
      const song = cell.findAll(({ type }) => String(type) === "song")[0];
      return song === undefined
        ? []
        : [
            {
              name: String(song.props["name"]),
              top: Number(styleOf(cell.props)["top"]),
              slides: cell.props["layout"] !== undefined,
            },
          ];
    });
  const inSight = (): Sight => {
    const at = new Map(cells().map(({ top, name }) => [top + HEAD, name]));
    const first = Math.max(0, Math.floor((shown - HEAD) / ROW));
    return {
      head: String(tree?.root.findAll(({ type }) => String(type) === "head")[0]?.props["name"]),
      rows: Array.from({ length: FITS }, (_, row) => at.get(HEAD + (first + row) * ROW)),
    };
  };
  /** Mounts what React has: Android keeps the scroll within the rows, then steady on its anchor. */
  const mount = () => {
    if (tree === undefined) return;
    const views = tree.root
      .findAll(({ type }) => String(type) === "view")
      .map(({ props }) => styleOf(props));
    const view = views.find(({ height }) => height === ANCHOR);
    const content = views.find(({ height, opacity }) => height !== ANCHOR && opacity !== undefined);
    const long = Number(content?.["height"]);
    if (!(long > 0)) return;
    const clamp = (y: number) => Math.max(0, Math.min(y, HEAD + long - SCREEN));
    const now = Number(view?.["top"] ?? 0);
    shown = clamp(clamp(shown) + now - anchor);
    anchor = now;
    seen.push(inSight());
  };
  function Page() {
    const now = useFindInLegendList(list, songs, describe, true, inTab, false, indexing, prepare);
    useLayoutEffect(() => keep(now));
    return createElement(List, {
      ref: list,
      data: now.shown,
      keyExtractor: (song: string) => song,
      renderItem: ({ item }: { item: string }) => createElement("song", { name: item }),
      ListHeaderComponent: createElement("head", { name: now.headed === null ? "whole" : "found" }),
      getFixedItemSize: () => ROW,
      estimatedItemSize: ROW,
      estimatedListSize: { width: 400, height: SCREEN },
      recycleItems: true,
      maintainVisibleContentPosition: keepsPlace ? { data: true, size: true } : undefined,
      itemLayoutAnimation: () => ({ initialValues: {}, animations: {} }),
    });
  }
  const pass = async (ms: number) => {
    for (let left = ms; left > 0; left -= 10) {
      await act(async () => t.mock.timers.tick(10));
      const due = sent.filter(({ at }) => at <= Date.now()).at(-1);
      sent = sent.filter(({ at }) => at > Date.now());
      if (due !== undefined) {
        shown = due.y;
        mount();
      }
      if (heard === shown) continue;
      heard = shown;
      act(() =>
        tree!.root
          .find(({ type }) => String(type) === "scroll")
          .props["onScroll"]({
            nativeEvent: {
              contentOffset: { x: 0, y: shown },
              contentSize: { width: 400, height: HEAD + find.shown.length * ROW },
              layoutMeasurement: { width: 400, height: SCREEN },
            },
          }),
      );
    }
  };
  act(() => {
    tree = create(createElement(Profiler, { id: "list", onRender: mount }, createElement(Page)));
  });
  await pass(200);
  return {
    pass,
    find: () => find,
    shown: () => shown,
    /** Scrolls the list with a finger. */
    scroll: async (y: number) => {
      while (shown < y) {
        shown = Math.min(y, shown + SCREEN * 2);
        await pass(20);
      }
      await pass(1_000);
    },
    jump: async (index: number) => {
      await act(async () => jumpWithRows(list.current!, index));
      await pass(1_500);
    },
    /** Types [words], and gives every sight Android showed from then until the list was still. */
    type: async (words: string) => {
      seen = [];
      await act(async () => find.onChange(words));
      await pass(200);
      return seen;
    },
    inSight,
    cells,
    end: () => {
      act(() => tree?.unmount());
      native.scrollTo = () => {};
      laidOut.row = 800;
    },
  };
};

const sightOf = (head: string, from: readonly string[], at = 0): Sight => ({
  head,
  rows: from.slice(at, at + FITS),
});
const odd = songs.filter((song) => song.includes("odd"));
const odd1 = odd.filter((song) => song.includes("odd 1"));

/** Android showed [before], then [after], and nothing else. */
const turnsOnce = (seen: readonly Sight[], before: Sight, after: Sight) => {
  const at = seen.findIndex(({ rows, head }) => rows[0] === after.rows[0] && head === after.head);
  assert.notEqual(at, -1, "the new rows show");
  for (const [index, sight] of seen.entries())
    assert.deepEqual(sight, index < at ? before : after, `sight ${index} of ${seen.length}`);
};

for (const indexing of ["atOnce", "inTurns"] as const)
  test(`results take the old rows' place at once after a jump, and clearing goes back (${indexing})`, async (t) => {
    const page = await open(t, indexing);
    try {
      await page.jump(1_000);
      const left = page.shown();
      const whole = sightOf("whole", songs, 1_000);
      assert.deepEqual(page.inSight(), whole);

      const found = sightOf("found", odd);
      turnsOnce(await page.type("odd"), whole, found);
      assert.deepEqual(page.find().shown, odd);
      assert.equal(page.shown(), 0);
      assert.ok(
        page.cells().every(({ slides }) => !slides),
        "no row slides in from the old place",
      );

      // Another word, from deep in the results, starts at their first one too.
      await page.jump(500);
      const other = sightOf("found", odd1);
      turnsOnce(await page.type("odd 1"), sightOf("found", odd, 500), other);
      assert.equal(page.shown(), 0);

      turnsOnce(await page.type(""), other, whole);
      assert.equal(page.shown(), left);
    } finally {
      page.end();
    }
  });

test("clearing a query with fewer songs than a screen goes back at once", async (t) => {
  const page = await open(t, "atOnce");
  try {
    await page.jump(1_000);
    const left = page.shown();
    await page.type("odd 111");
    const few = page.inSight();
    turnsOnce(await page.type(""), few, sightOf("whole", songs, 1_000));
    assert.equal(page.shown(), left);
  } finally {
    page.end();
  }
});

for (const keepsPlace of [false, true])
  test(`few results, typed after a finger scrolled a list that ${keepsPlace ? "keeps" : "doesn't keep"} its rows in place`, async (t) => {
    const page = await open(t, "atOnce", { keepsPlace });
    try {
      const deep = HEAD + 1_500 * ROW;
      await page.scroll(deep);
      const whole = sightOf("whole", songs, 1_500);
      const seen = await page.type("odd 11");
      const few = page.inSight();
      assert.equal(page.shown(), 0);
      assert.equal(few.rows[0], "song odd 11");
      turnsOnce(seen, whole, few);
      turnsOnce(await page.type(""), few, whole);
      assert.equal(page.shown(), deep);
    } finally {
      page.end();
    }
  });

for (const indexing of ["atOnce", "inTurns"] as const)
  test(`the old rows stay until the latest results are read (${indexing})`, async (t) => {
    const reads: { readonly rows: readonly string[]; index: number; ready: () => void }[] = [];
    const page = await open(t, indexing, {
      prepare: (rows, index, ready) => void reads.push({ rows, index, ready }),
    });
    try {
      await page.jump(1_000);
      const whole = sightOf("whole", songs, 1_000);
      for (const words of ["odd", "odd 1"])
        for (const sight of await page.type(words)) assert.deepEqual(sight, whole);
      assert.equal(page.find().query, "odd 1", "the field answers at once");
      assert.deepEqual(
        reads.map(({ rows, index }) => [rows[0], index]),
        [
          [odd[0], 0],
          [odd1[0], 0],
        ],
      );
      await act(async () => reads[0]!.ready());
      assert.deepEqual(page.inSight(), whole, "the first words' rows are no longer wanted");
      await act(async () => reads[1]!.ready());
      assert.deepEqual(page.inSight(), sightOf("found", odd1));

      await page.pass(200);
      await page.type("");
      assert.deepEqual(page.inSight(), sightOf("found", odd1));
      assert.equal(reads[2]!.rows, songs);
      assert.equal(reads[2]!.index, 1_000);
      await act(async () => reads[2]!.ready());
      assert.deepEqual(page.inSight(), whole);
    } finally {
      page.end();
    }
  });

test("words typed one after another end on the last ones' results", async (t) => {
  const page = await open(t, "atOnce");
  try {
    await page.jump(1_000);
    await act(async () => {
      page.find().onChange("o");
      page.find().onChange("od");
      page.find().onChange("odd 1");
    });
    await page.pass(200);
    assert.deepEqual(page.find().shown, odd1);
    assert.deepEqual(page.inSight(), sightOf("found", odd1));
  } finally {
    page.end();
  }
});

test("a query typed at the top moves nothing, and its rows still slide", async (t) => {
  const page = await open(t, "atOnce");
  try {
    await page.type("odd");
    assert.ok(page.cells().every(({ slides }) => slides));
    assert.equal(page.shown(), 0);
    assert.deepEqual(page.inSight(), sightOf("found", odd));
  } finally {
    page.end();
  }
});

test("a field in a tab leaves the list where it stands", async (t) => {
  const page = await open(t, "atOnce", { inTab: true });
  try {
    await page.jump(1_000);
    const left = page.shown();
    await page.type("odd");
    assert.equal(page.shown(), left);
  } finally {
    page.end();
  }
});
