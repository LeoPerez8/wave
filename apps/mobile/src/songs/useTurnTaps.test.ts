import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { makeExternalStore } from "@wave/client/externalStore";
import { createElement, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubImports } from "../perf/renderHarness.ts";

// A tap on a song still whole on screen did nothing as a new order came: React had let go of its
// row, and the one that took its place wasn't in yet (#3358).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const url = import.meta.resolve("./useTurnTaps.ts");
const [{ useFingerLift, useTurnTaps }] = await loadWithStubs<[typeof import("./useTurnTaps.ts")]>(
  [url],
  {
    ...nativeStubs(),
    ...stubImports([url], /^react$/, {
      "@/motion/measureRect": {
        measureRectNow: "() => ({ left: 0, top: 100, right: 400, bottom: 900 })",
      },
      "@/settings/longPressDelay": { useLongPressDelayMs: "() => 400" },
    }),
  },
);

const ROW = 56;
const HEAD = 120;

const listOf = (t: TestContext) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const turning = makeExternalStore(false);
  const taps: string[] = [];
  const state = {
    scroll: 0,
    startBuffered: 0,
    endBuffered: 9,
    positionAtIndex: (index: number) => index * ROW,
    sizeAtIndex: () => ROW,
  };
  const list = { current: { getState: () => state } } as never;
  let finger!: ReturnType<typeof useFingerLift>;
  let given!: ReturnType<typeof useTurnTaps>;
  function List({ rows }: { rows: string }) {
    const lifting = useFingerLift();
    const answers = useTurnTaps({
      list,
      data: [...rows],
      keyOf: (row) => (row === "-" ? undefined : row),
      end: 80,
      inSight: { turning },
      finger: lifting,
      onTap: (key) => void taps.push(key),
    });
    useLayoutEffect(() => {
      finger = lifting;
      given = answers;
    });
    return null;
  }
  let tree!: ReactTestRenderer;
  const show = (rows: string) =>
    act(() => {
      if (tree) tree.update(createElement(List, { rows }));
      else tree = create(createElement(List, { rows }));
    });
  show("abc-e");
  given.onHeaderLayout({ nativeEvent: { layout: { height: HEAD } } } as never);
  const event = (y: number, timestamp: number, x = 50) =>
    ({
      nativeEvent: { pageX: x, pageY: y, timestamp, touches: [{}] },
      currentTarget: {},
    }) as never;
  /** The middle of the row at [index], in the window. */
  const rowY = (index: number) => 100 + HEAD + index * ROW + ROW / 2 - state.scroll;
  return {
    show,
    state,
    taps,
    turning,
    rowY,
    down: (y: number, x?: number, at = 0) => given.touches.onTouchStart(event(y, at, x)),
    /** A finger down on a row Android let take it: the list hears it after the row. */
    downOnRow: (y: number) => {
      finger.onRowTouch();
      given.touches.onTouchStart(event(y, 0));
    },
    up: (y: number, at = 60, x?: number) => given.touches.onTouchEnd(event(y, at, x)),
    cancel: () => given.touches.onTouchCancel(),
    whenLifted: (run: () => void) => finger.whenLifted(run),
    end: () => act(() => tree.unmount()),
  };
};

test("a tap as the order turns is for the row in sight, before and after the new rows come", (t) => {
  const list = listOf(t);
  list.turning.set(true);
  list.down(list.rowY(1));
  list.up(list.rowY(1));
  list.show("eca-b");
  list.down(list.rowY(1));
  list.up(list.rowY(1));
  assert.deepEqual(list.taps, ["b", "b"]);
  list.state.scroll = 90;
  list.down(list.rowY(4));
  // The finger came down on the old row, however little of it shows as it lifts.
  list.turning.set(false);
  list.up(list.rowY(4));
  assert.deepEqual(list.taps, ["b", "b", "e"]);
  list.downOnRow(list.rowY(1));
  list.up(list.rowY(1));
  assert.equal(list.taps.length, 3, "a row answers for itself once the new order is half in");
  list.end();
});

test("a finger that Android kept from the rows as the turn ended is still the list's", (t) => {
  const list = listOf(t);
  t.mock.method(performance, "now", () => 1_000);
  list.turning.set(true);
  list.show("eca-b");
  list.turning.set(false);
  const y = list.rowY(1);
  for (const at of [990, 1_010, 1_200]) {
    list.down(y, undefined, at);
    list.up(y, at + 60);
  }
  assert.deepEqual(list.taps, ["b", "c"], "the old row, the new one, and then none");
  list.end();
});

test("a scroll, a hold, the head and what is no song play nothing as the order turns", (t) => {
  const list = listOf(t);
  list.turning.set(true);
  const y = list.rowY(1);
  list.down(y);
  list.up(y + 30);
  list.down(y);
  list.up(y, 400);
  list.down(y);
  list.cancel();
  list.up(y);
  // A button at the row's end.
  list.down(y, 330);
  list.up(y, 60, 330);
  for (const other of [100 + HEAD - 20, list.rowY(3), list.rowY(7)]) {
    list.down(other);
    list.up(other);
  }
  assert.deepEqual(list.taps, []);
  list.end();
});

test("a new order waits for the finger on a row, but not for long", (t) => {
  const list = listOf(t);
  let ran = 0;
  const change = () => void ran++;
  list.whenLifted(change);
  assert.equal(ran, 1, "with no finger down it comes at once");
  list.down(list.rowY(1));
  list.whenLifted(change);
  assert.equal(ran, 1);
  list.up(list.rowY(1));
  assert.equal(ran, 2);
  assert.deepEqual(list.taps, [], "that row's own press played it");
  list.down(list.rowY(1));
  list.whenLifted(change);
  list.cancel();
  assert.equal(ran, 3, "a scroll lets it go");
  list.down(list.rowY(1));
  list.whenLifted(change);
  t.mock.timers.tick(500);
  assert.equal(ran, 4);
  t.mock.timers.tick(1_000);
  list.up(list.rowY(1));
  assert.equal(ran, 4);
  list.end();
});
