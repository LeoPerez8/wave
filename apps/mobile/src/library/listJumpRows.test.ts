import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createPagedRows, type PagedRows } from "@wave/core";
import {
  type ComponentProps,
  createElement,
  createRef,
  Profiler,
  useSyncExternalStore,
} from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { LegendListRef, OnViewableItemsChangedInfo } from "@legendapp/list/react-native";

import { AnimatedLegendList, laidOut, LegendList, native } from "../perf/phoneLegendList.ts";
import { goWithRows, jumpWithRows, type PrepareRows } from "./listJump.ts";

// A jump took the rows in sight to the new place while Android still showed the old one, or showed
// the new place before its rows were there: the list stood empty for 110 ms (#3358).

const ROW = 56;
const SCREEN = 800;
const COUNT = 2_600;
/** The list's rows end here: its last jump can't go further. */
const LAST = COUNT * ROW - SCREEN;
/** What fits on screen and around it, at the place left and at the one gone to. */
const MOST_MOUNTED = 90;

const songs = Array.from({ length: COUNT }, (_, at) => `song ${at}`);

/** Scrubs a list over its songs, on a phone that scrolls [lag] jumps' worth of time after it is told. */
const scrub = async (
  t: TestContext,
  List: typeof LegendList,
  slides: boolean,
  lag: number,
  prepare?: PrepareRows,
) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  laidOut.row = ROW;
  const list = createRef<LegendListRef>();
  /** Where Android shows the list, and the moves it has yet to hear of. */
  let shown = 0;
  let sent: { y: number; at: number }[] = [];
  let checks = 0;
  const landed: number[] = [];
  let opened = false;
  let tree: ReactTestRenderer | undefined;
  native.scrollTo = ({ y }) => void sent.push({ y, at: Date.now() + lag });

  const mounted = () => {
    const places = new Map<number, string>();
    if (tree === undefined) return places;
    for (const { props, parent } of tree.root.findAll((node) => String(node.type) === "song")) {
      let cell = parent;
      let top: unknown;
      while (cell !== null && top === undefined) {
        const style = Object.assign({}, ...[cell.props["style"]].flat(9).filter(Boolean));
        if (style.position === "absolute") top = style.top;
        cell = cell.parent;
      }
      places.set(top as number, props["name"] as string);
    }
    return places;
  };
  const covered = (when: string) => {
    if (!opened) return;
    checks++;
    const rows = mounted();
    const from = Math.floor(shown / ROW);
    for (let row = from; row * ROW < shown + SCREEN; row++)
      assert.equal(rows.get(row * ROW), songs[row], `${when}: row ${row} at ${shown}`);
  };
  const pass = async (ms: number) => {
    for (let left = ms; left > 0; left -= 10) {
      await act(async () => t.mock.timers.tick(10));
      const due = sent.filter(({ at }) => at <= Date.now());
      sent = sent.filter(({ at }) => at > Date.now());
      const to = due.at(-1)?.y;
      if (to === undefined) continue;
      shown = Math.min(to, LAST);
      covered("as Android scrolls");
      act(() =>
        tree!.root
          .find(({ type }) => String(type) === "scroll")
          .props["onScroll"]({
            nativeEvent: {
              contentOffset: { x: 0, y: shown },
              contentSize: { width: 400, height: COUNT * ROW },
              layoutMeasurement: { width: 400, height: SCREEN },
            },
          }),
      );
      covered("once the list hears of it");
    }
  };
  act(() => {
    tree = create(
      createElement(
        Profiler,
        { id: "list", onRender: () => covered("a commit") },
        createElement(List<string>, {
          ref: list,
          data: songs,
          keyExtractor: (song: string) => song,
          renderItem: ({ item }: { item: string }) => createElement("song", { name: item }),
          getFixedItemSize: () => ROW,
          estimatedItemSize: ROW,
          estimatedListSize: { width: 400, height: SCREEN },
          maintainVisibleContentPosition: false,
          recycleItems: true,
          ...(slides
            ? { itemLayoutAnimation: () => ({ initialValues: {}, animations: {} }) }
            : undefined),
        }),
      ),
    );
  });
  await pass(200);
  opened = true;
  covered("as it opens");
  return {
    pass,
    jump: async (index: number) => {
      await act(async () => {
        if (prepare === undefined) jumpWithRows(list.current!, index);
        else goWithRows(list, index, prepare, () => landed.push(index));
      });
      covered("after the jump");
    },
    shown: () => shown,
    checks: () => checks,
    landed,
    rows: () => mounted().size,
    end: () => {
      act(() => tree?.unmount());
      native.scrollTo = () => {};
      laidOut.row = 800;
    },
  };
};

for (const [name, List, slides] of [
  ["a plain list", LegendList, false],
  ["a list whose rows slide", AnimatedLegendList as unknown as typeof LegendList, true],
] as const)
  for (const lag of [0, 110, 400])
    test(`${name} is never empty under a finger on its index, on a phone that scrolls ${lag} ms late`, async (t) => {
      const list = await scrub(t, List, slides, lag);
      try {
        for (const index of [1_000, 400, 420, 2_000, 0, 2_599, 1_300, 1_310, 60]) {
          await list.jump(index);
          await list.pass(250);
        }
        await list.pass(1_000);
        assert.equal(list.shown(), 60 * ROW);
        assert.ok(list.checks() > 20);
        assert.ok(list.rows() <= MOST_MOUNTED, `${list.rows()} rows mounted`);
      } finally {
        list.end();
      }
    });

/** How long the Library takes to read a page, on a busy phone. */
const READ = 120;

/** Songs as Library › Songs draws them: read a page at a time as [pages] hears what is on screen. */
const pagedOf = () => {
  let version = 0;
  const pages: PagedRows<string, { id: string }> = createPagedRows({
    keyOf: (row: { id: string }) => row.id,
    read: (ids, settle) => {
      setTimeout(() => settle(ids.map((id) => ({ id }))), READ);
    },
  });
  pages.subscribe(() => version++);
  pages.setOrder(
    songs,
    songs.slice(0, 100).map((id) => ({ id })),
  );
  const PagedList = (props: ComponentProps<typeof AnimatedLegendList<string>>) => {
    const extraData = useSyncExternalStore(pages.subscribe, () => version);
    return createElement(AnimatedLegendList<string>, {
      ...props,
      extraData,
      renderItem: ({ item }: { item: string }) =>
        createElement("song", { name: pages.rowOf(item)?.id ?? "no text" }),
      onViewableItemsChanged: ({
        startBuffered,
        endBuffered,
      }: OnViewableItemsChangedInfo<string>) =>
        pages.view(Math.max(0, startBuffered), endBuffered + 1),
    });
  };
  return { pages, List: PagedList as unknown as typeof LegendList };
};

for (const lag of [0, 110, 400])
  test(`a song in sight never loses its text under a finger on the index, ${lag} ms late`, async (t) => {
    const paged = pagedOf();
    const list = await scrub(t, paged.List, true, lag, paged.pages.prepare);
    try {
      for (const [index, ms] of [
        [1_000, 250],
        [400, 60],
        [420, 250],
        [2_000, 150],
        [0, 60],
        [2_599, 250],
        [1_300, 130],
        [2_000, 250],
        [60, 250],
      ] as const) {
        await list.jump(index);
        await list.pass(ms);
      }
      await list.pass(1_000);
      assert.equal(list.shown(), 60 * ROW);
      assert.deepEqual(list.landed, [1_000, 420, 2_000, 0, 2_599, 1_300, 2_000, 60]);
      assert.ok(list.checks() > 20);
    } finally {
      list.end();
    }
  });

test("only a list's first jump waits a frame for its rows, and never undoes a later one", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const moves: number[] = [];
  const view = { scrollTo: ({ y }: { y: number }) => void moves.push(y) };
  const list = {
    getNativeScrollRef: () => view,
    scrollToIndex: ({ index }: { index: number }) => view.scrollTo({ y: index }),
  };
  jumpWithRows(list, 1);
  await Promise.resolve();
  assert.deepEqual(moves, []);
  t.mock.timers.tick(1);
  assert.deepEqual(moves, [1]);
  jumpWithRows(list, 2);
  await Promise.resolve();
  assert.deepEqual(moves, [1, 2]);

  const other = { scrollTo: view.scrollTo };
  const second = {
    getNativeScrollRef: () => other,
    scrollToIndex: ({ index }: { index: number }) => other.scrollTo({ y: index }),
  };
  jumpWithRows(second, 3);
  jumpWithRows(second, 4);
  await Promise.resolve();
  t.mock.timers.tick(1);
  assert.deepEqual(moves, [1, 2, 4]);
});
