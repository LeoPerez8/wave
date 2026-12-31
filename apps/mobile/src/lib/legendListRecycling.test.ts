import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, createRef, Profiler, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { LegendListRef } from "@legendapp/list/react-native";

import { AnimatedLegendList, laidOut } from "../perf/phoneLegendList.ts";

// Legend List took no mounted row's view for another in a list with both `recycleItems` and
// `itemLayoutAnimation`, so each row scrolled past or shuffled away stayed mounted, and the next
// change drew them all: 2,600 for a playlist scrolled to its end (#3358). Wave's patch takes one
// that is drawn out of sight, and only such a one: a view in sight would slide from its old place.

const ROW = 56;
const SCREEN = 800;
/** What fits on screen, the draw distance around it, and the rows a change has just sent away. */
const MOST_MOUNTED = 60;

type Cell = { readonly song: string; readonly top: number };
type Songs = readonly string[];

const songs = (count: number): Songs => Array.from({ length: count }, (_, at) => `song ${at}`);

/** A made-up shuffle, the same on each run. */
let seed = 7;
const shuffled = (list: Songs): Songs => {
  const next = [...list];
  for (let at = next.length - 1; at > 0; at--) {
    seed = (seed * 48271) % 2147483647;
    const other = seed % (at + 1);
    [next[at], next[other]] = [next[other]!, next[at]!];
  }
  return next;
};

/** A mounted list, followed cell by cell through each change. */
const mount = (first: Songs) => {
  const list = createRef<LegendListRef>();
  const slide = () => ({ initialValues: {}, animations: {} });
  let data = first;
  let scroll = 0;
  let tree!: ReactTestRenderer;
  const drawn = () =>
    createElement(AnimatedLegendList<string>, {
      ref: list,
      data,
      keyExtractor: (song) => song,
      renderItem: ({ item }) => createElement("song", { name: item }),
      getFixedItemSize: () => ROW,
      estimatedItemSize: ROW,
      estimatedListSize: { width: 400, height: SCREEN },
      itemLayoutAnimation: slide,
      maintainVisibleContentPosition: false,
      recycleItems: true,
    });
  /** The mounted cells, each by the instance that stays as it takes another row. */
  const cells = () =>
    new Map<object, Cell>(
      tree.root
        .findAll(({ type }) => String(type) === "cell")
        .map((cell) => {
          assert.equal(cell.props["layout"], slide, "a cell never drops its transition");
          const style = Object.assign({}, ...[cell.props["style"]].flat(9).filter(Boolean));
          const [song] = cell.findAll(({ type }) => String(type) === "song");
          return [cell, { song: song!.props["name"] as string, top: style.top }];
        }),
    );
  const inSight = ({ top }: Cell) => top + ROW > scroll && top < scroll + SCREEN;
  /** Runs [change], then checks each cell's row and where it was taken from. */
  const step = (name: string, change: () => void) => {
    const before = cells();
    act(change);
    const after = cells();
    for (const [cell, { song }] of after) {
      const was = before.get(cell);
      if (was === undefined || was.song === song) continue;
      assert.ok(!inSight(was), `${name}: ${was.song}'s cell, in sight, went to ${song}`);
    }
    const shown = [...after.values()].filter((cell) => inSight(cell)).sort((a, b) => a.top - b.top);
    const start = Math.floor(scroll / ROW);
    assert.deepEqual(
      shown.map(({ song }) => song),
      data.slice(start, Math.ceil((scroll + SCREEN) / ROW)),
      `${name}: each place in sight shows its own song, once`,
    );
    for (const { song, top } of after.values()) assert.equal(top, data.indexOf(song) * ROW, name);
  };
  act(() => void (tree = create(drawn())));
  return {
    cells,
    show: (name: string, next: Songs) =>
      step(name, () => {
        data = next;
        tree.update(drawn());
      }),
    scrollTo: (name: string, to: number) =>
      step(name, () => {
        scroll = to;
        tree.root
          .find(({ type }) => String(type) === "scroll")
          .props["onScroll"]({
            nativeEvent: {
              contentOffset: { x: 0, y: to },
              contentSize: { width: 400, height: data.length * ROW },
              layoutMeasurement: { width: 400, height: SCREEN },
            },
          });
      }),
    get data() {
      return data;
    },
    unmount: () => act(() => tree.unmount()),
  };
};

test("a list that slides its rows keeps only a few mounted, however far it is scrolled or shuffled", () => {
  laidOut.row = ROW;
  const list = mount(songs(2_600));
  try {
    for (let to = 0; to <= 2_600 * ROW - SCREEN; to += 2_000) list.scrollTo("scrolling", to);
    assert.ok(list.cells().size <= MOST_MOUNTED, `${list.cells().size} mounted after scrolling`);
    for (let time = 0; time < 10; time++) list.show("a shuffle", shuffled(list.data));
    assert.ok(list.cells().size <= MOST_MOUNTED, `${list.cells().size} mounted after shuffling`);
  } finally {
    list.unmount();
    laidOut.row = 800;
  }
});

test("a cell in sight never takes another row, so none slides in from another's place", () => {
  laidOut.row = ROW;
  const list = mount(songs(2_600));
  try {
    for (const at of [0, 40_000]) {
      list.scrollTo("a fast fling", at);
      const top = Math.ceil(at / ROW);
      list.show("a shuffle", shuffled(list.data));
      list.show("a sort", [...list.data].sort());
      list.show("a sort the other way", [...list.data].reverse());
      const removed = new Set(list.data.slice(top + 2, top + 3));
      list.show(
        "a removal",
        list.data.filter((song) => !removed.has(song)),
      );
      list.show(
        "several removed",
        list.data.filter((_, place) => place < top || place % 2 === 0),
      );
      for (const to of [at + 3_000, at + 9_000, at + 30_000, at + 26_000, at + 500, at])
        list.scrollTo("a fast fling", to);
      list.show("all back, shuffled", shuffled(songs(2_600)));
    }
  } finally {
    list.unmount();
    laidOut.row = 800;
  }
});

test("another order swaps the rows in sight in one commit that draws little more than a screen", async () => {
  laidOut.row = ROW;
  const slide = () => ({ initialValues: {}, animations: {} });
  const mounted: string[] = [];
  const Song = ({ name }: { name: string }) => {
    useLayoutEffect(() => {
      mounted.push(name);
      return () => void mounted.splice(mounted.indexOf(name), 1);
    }, [name]);
    return null;
  };
  /** How many of each order were mounted after each commit. */
  const commits: { old: number; next: number }[] = [];
  const count = (end: string) => mounted.filter((name) => name.endsWith(end)).length;
  const drawn = (data: Songs, order: string) =>
    createElement(
      Profiler,
      {
        id: "list",
        onRender: () => void commits.push({ old: count("|0"), next: count("|1") }),
      },
      createElement(AnimatedLegendList<string>, {
        data,
        keyExtractor: (song) => song + order,
        renderItem: ({ item }) => createElement(Song, { key: order, name: item + order }),
        getFixedItemSize: () => ROW,
        estimatedItemSize: ROW,
        estimatedListSize: { width: 400, height: SCREEN },
        itemLayoutAnimation: slide,
        maintainVisibleContentPosition: false,
        recycleItems: true,
      }),
    );
  const wait = (ms: number) => act(() => new Promise<void>((done) => setTimeout(done, ms)));
  const first = songs(2_600);
  let tree!: ReactTestRenderer;
  await act(async () => void (tree = create(drawn(first, "|0"))));
  try {
    await wait(50);
    const inSight = Math.ceil(SCREEN / ROW);
    assert.ok(count("|0") >= inSight);
    commits.length = 0;
    await act(async () => tree.update(drawn(shuffled(first), "|1")));
    const swapped = commits.findIndex(({ next }) => next > 0);
    assert.ok(
      commits.slice(0, swapped).every(({ old }) => old >= inSight),
      "whole until then",
    );
    assert.equal(commits[swapped]!.old, 0, "no song of both orders");
    const { next } = commits[swapped]!;
    assert.ok(next >= inSight && next <= inSight + 2, `${next} rows drawn in the swap`);
    await wait(200);
    assert.equal(count("|1"), next, "nothing more is drawn while they fade");
    await wait(300);
    assert.ok(count("|1") > next, "the rest of the draw distance follows");
  } finally {
    act(() => tree.unmount());
    laidOut.row = 800;
  }
});
