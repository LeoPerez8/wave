import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, createRef, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { LegendListRef } from "@legendapp/list/react-native";

import { AnimatedLegendList, laidOut, native } from "../perf/phoneLegendList.ts";

// The Queue, shuffled far down Up Next, goes back to its start: the list hears of its new rows and
// of the jump in one change, and Android says it has moved whenever it gets to it. Whatever the
// timing, the rows where Android ends up are drawn (#3358). The Queue's songs keep their keys; a
// song list's take another in each order, so that each old row fades out in a view of its own.

const ROW = 56;
const SCREEN = 650;
const COUNT = 3_856;
const START = 2;
const wait = (ms: number) => act(() => new Promise<void>((done) => setTimeout(done, ms)));

const mount = async (event: "at once" | "late" | "never", keys: "same" | "other") => {
  const list = createRef<LegendListRef>();
  const at = { native: 0 };
  let order = 0;
  let tree!: ReactTestRenderer;
  const data = () =>
    Array.from({ length: COUNT + START + 1 }, (_, place) =>
      place <= START ? `head ${place}` : `song ${(place * (order * 2 + 1)) % 3863}`,
    );
  let rows = data();
  const tell = () =>
    tree.root
      .find(({ type }) => String(type) === "scroll")
      .props["onScroll"]({
        nativeEvent: {
          contentOffset: { x: 0, y: at.native },
          contentSize: { width: 400, height: rows.length * ROW },
          layoutMeasurement: { width: 400, height: SCREEN },
        },
      });
  native.scrollTo = ({ y }) => {
    at.native = y;
    if (event === "at once") tell();
    if (event === "late") setTimeout(() => act(tell), 300);
  };
  const Queue = ({ songs, turn }: { songs: string[]; turn: number }) => {
    useLayoutEffect(() => {
      if (turn > 0) void list.current?.scrollToOffset({ offset: START * ROW, animated: false });
    }, [turn]);
    return createElement(AnimatedLegendList<string>, {
      ref: list,
      data: songs,
      keyExtractor: (song: string) =>
        keys === "same" || song.startsWith("head") || turn % 2 === 0 ? song : `${song}~`,
      renderItem: ({ item }: { item: string }) => createElement("song", { name: item }),
      getFixedItemSize: () => ROW,
      getItemType: (item: string) => (item.startsWith("head") ? item : "song"),
      estimatedItemSize: ROW,
      estimatedListSize: { width: 400, height: SCREEN },
      itemLayoutAnimation: () => ({ initialValues: {}, animations: {} }),
      initialScrollOffset: START * ROW,
      stickyHeaderIndices: [START],
      maintainVisibleContentPosition: false,
      recycleItems: true,
    } as never);
  };
  const drawn = () => createElement(Queue, { songs: rows, turn: order });
  await act(async () => void (tree = create(drawn())));
  await wait(600);
  const cells = () =>
    new Map(
      tree.root
        .findAll(({ type }) => String(type) === "cell")
        .flatMap((cell) => {
          const style = Object.assign({}, ...[cell.props["style"]].flat(9).filter(Boolean));
          const [song] = cell.findAll(({ type }) => String(type) === "song");
          const row = { top: style.top as number, name: song?.props["name"] as string };
          return song ? [[cell as object, row] as const] : [];
        }),
    );
  return {
    turn: () =>
      act(async () => {
        order++;
        rows = data();
        tree.update(drawn());
      }),
    fling: async (to: number, steps = 4) => {
      const from = at.native;
      for (let step = 1; step <= steps; step++) {
        at.native = from + ((to - from) * step) / steps;
        await act(async () => tell());
        await wait(16);
      }
    },
    /** Every view of the list, by the instance that stays as it takes another row. */
    cells,
    /** The views on screen. */
    inSight: () => {
      const shown = [...cells()].filter(
        ([, { top }]) => top + ROW > at.native && top < at.native + SCREEN,
      );
      return new Map(shown);
    },
    /** The places on screen whose row isn't there. */
    missing: () => {
      const drawn = new Set([...cells().values()].map(({ top, name }) => `${top} ${name}`));
      const places: number[] = [];
      for (let place = Math.floor(at.native / ROW); place * ROW < at.native + SCREEN; place++)
        if (place > START && !drawn.has(`${place * ROW} ${rows[place]}`)) places.push(place);
      return places;
    },
    unmount: () => act(async () => tree.unmount()),
  };
};

for (const [event, keys] of [
  ["at once", "same"],
  ["late", "same"],
  ["never", "same"],
  ["late", "other"],
] as const)
  test(`an order taken far down a list with the ${keys} keys draws its rows, Android telling its scroll ${event}`, async () => {
    laidOut.row = ROW;
    laidOut.list = SCREEN;
    const list = await mount(event, keys);
    try {
      await list.fling(9_000);
      await list.fling(90_000);
      await wait(500);
      assert.deepEqual(list.missing(), [], "at rest, far down");
      for (const turn of [1, 2]) {
        const before = list.inSight();
        await list.turn();
        const after = list.cells();
        if (keys === "other")
          for (const [cell, { name }] of before)
            assert.ok(!after.has(cell), `${name} fades out in a view of its own`);
        assert.deepEqual(list.missing(), [], `turn ${turn}, at once`);
        await list.fling(20_000);
        assert.deepEqual(list.missing(), [], `turn ${turn}, flung`);
        await wait(500);
        assert.deepEqual(list.missing(), [], `turn ${turn}, at rest`);
        assert.ok(list.cells().size < 90, `${list.cells().size} rows mounted`);
        await list.fling(80_000);
        await wait(100);
      }
    } finally {
      await list.unmount();
      laidOut.row = laidOut.list = 800;
      native.scrollTo = () => {};
    }
  });
