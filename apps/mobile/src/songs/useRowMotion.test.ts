import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useEffect, type ReactNode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  stubImports,
  stubModule,
} from "../perf/renderHarness.ts";

import type { RowMotion } from "./useRowMotion.tsx";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const url = import.meta.resolve("./useRowMotion.tsx");
const phone = globalThis as { waveStill?: boolean };
const scope = globalThis as unknown as { __waveTimingDone?: (finished: boolean) => void };
/** What waits for the UI thread, and for the next frame. */
const ui: (() => void)[] = [];
const frames: (() => void)[] = [];
Object.assign(globalThis, {
  __ui: ui,
  requestAnimationFrame: (run: () => void) => frames.push(run),
});
const reanimated = JSON.stringify(countingReanimated);
const measured = stubModule(`
  export * from ${reanimated};
  import Animated from ${reanimated};
  import { createElement, useLayoutEffect } from ${JSON.stringify(import.meta.resolve("react"))};
  let mounts = 0;
  export const mountCount = () => mounts;
  function View(props) {
    useLayoutEffect(() => { mounts++; }, []);
    return createElement(Animated.View, props);
  }
  export default { ...Animated, View };
`);
const { mountCount }: { mountCount: () => number } = await import(measured);
const scrubUrl = import.meta.resolve("../catalog/spineScrub.ts");
const [{ useRowMotion }, { listPassing }] = await loadWithStubs<
  [typeof import("./useRowMotion.tsx"), typeof import("../catalog/spineScrub.ts")]
>([url, scrubUrl], {
  ...nativeStubs(),
  "react-native-reanimated": measured,
  "react-native-worklets": stubModule(`
    export const scheduleOnUI = run => void globalThis.__ui.push(run);
    export const scheduleOnRN = (run, ...args) => run(...args);
  `),
  ...stubImports(
    [url],
    /^(react$|@\/catalog\/spineScrub$|@wave\/client\/externalStore|@wave\/core|\.\/rowChange|@\/motion\/(useOrderFade|OrderRow)$|react-native-reanimated)/,
    {
      "@/lib/screenSight": { useScreenSight: "() => ({ visible: () => true })" },
      "@/motion/rowTransition": { rowTransition: '() => "slides"' },
    },
  ),
  // Shared with the order's own transitions (`useOrderFade`).
  "@/motion/motionDuration": stubModule(`
    export const useReducedMotion = () => globalThis.waveStill === true;
    export const motionDuration = ms => ms, layoutDuration = motionDuration;
    export const timingConfig = duration => ({ duration });
  `),
  "@/motion/MotionSlot": stubModule(
    `export const enterContent = () => "enters", leaveContent = () => null;`,
  ),
});

const { default: Animated } = await import(countingReanimated);
const keyOf = (row: string) => row;

const listOf = (still: boolean, motion: RowMotion | undefined, recycle = false) => {
  phone.waveStill = still;
  const mounts: string[] = [];
  const drawn: string[] = [];
  function Row({ id }: { id: string }) {
    useEffect(() => void mounts.push(id), [id]);
    return null;
  }
  function List({ rows, motion }: { rows: readonly string[]; motion: RowMotion | undefined }) {
    const moves = useRowMotion(rows, keyOf, motion);
    drawn.push(moves.rows.join(""));
    return moves.rows.map((id, index) =>
      createElement(
        "cell",
        { key: recycle ? index : moves.turned(id), slide: moves.slide },
        moves.wrap(createElement(Row, { id }), id) as ReactNode,
      ),
    );
  }
  let view: ReactTestRenderer | undefined;
  const show = (rows: readonly string[], next = motion) =>
    act(() => {
      const list = createElement(List, { rows, motion: next });
      if (view) view.update(list);
      else view = create(list);
    });
  return {
    show,
    mounts,
    animated: () => view!.root.findAllByType(Animated.View).length,
    rows: () => view!.root.findAllByType(Row),
    exits: () =>
      view!.root
        .findAll((node) => node.type === "view" && node.props.exiting)
        .map((node) => node.props.exiting),
    order: () => drawn.at(-1),
    slides: () => view!.root.findAll((node) => node.props.slide)[0]?.props.slide({}) === "slides",
    entering: () =>
      view!.root.findAll((node) => node.type === "view" && node.props.entering?.({}) === "enters")
        .length,
    /** How many rows Android hides until the UI thread has said how they enter. */
    hidden: () =>
      view!.root.findAll(({ type, props }) => String(type) === "view" && props.entering).length,
    /** Which rows take a touch, in the list's order. */
    touched: () =>
      view!.root
        .findAll((node) => String(node.type) === "cell")
        .map((cell) => cell.findAll((node) => node.props.pointerEvents === "none").length === 0),
    /** What each row's own style shows of it, whatever its entrance does. */
    ownOpacity: () =>
      view!.root
        .findAll((node) => String(node.type) === "view" && node.props.style?.opacity !== undefined)
        .map((node) => node.props.style.opacity as number),
    /** Android draws the change: the rows' entrances and exits start. */
    draw: () =>
      act(() => {
        for (const node of view!.root.findAll(({ type }) => String(type) === "view"))
          node.props.entering?.({});
      }),
    leave: () => act(() => view!.unmount()),
  };
};

test("cumulative animated mounts through recycling and arrival", (t) => {
  const start = mountCount();
  const list = listOf(false, { sort: "title" }, true);
  const totals: number[] = [];
  try {
    for (const rows of [
      ["a", "b"],
      ["c", "d"],
      ["b", "c", "d"],
      ["e", "f", "g"],
    ]) {
      list.show(rows);
      totals.push(mountCount() - start);
    }
    t.diagnostic(`Cumulative Animated.View mounts: ${totals.join(", ")}`);
    assert.deepEqual(totals, [2, 2, 4, 4]);
  } finally {
    list.leave();
  }
});

test("ordinary songs mount only the animated exit wrapper", () => {
  const list = listOf(false, { sort: "title" });
  list.show(["a", "b", "c"]);
  assert.equal(list.animated(), 3);
  assert.deepEqual(list.ownOpacity(), [1, 1, 1]);
  for (const row of list.rows()) {
    const inner = row.parent!;
    assert.equal(inner.props.collapsable, false);
    assert.equal(inner.props.accessible, undefined);
    assert.deepEqual(inner.props.style, { opacity: 1 });
  }
  list.leave();
});

test("recycling keeps the child except when a new arrival takes the cell", () => {
  const list = listOf(false, { sort: "title" }, true);
  list.show(["a", "b"]);
  const [first] = list.rows();
  list.show(["c", "d"]);
  assert.ok(list.rows()[0] === first);
  assert.equal(list.animated(), 2);
  list.show(["b", "c", "d"]);
  const [arrival] = list.rows();
  assert.ok(arrival !== first);
  assert.equal(list.entering(), 1);
  assert.equal(list.animated(), 4);
  list.show(["e", "f", "g"]);
  assert.ok(list.rows()[0] === arrival);
  assert.equal(list.animated(), 4);
  list.leave();
});

test("only the song that comes in enters, while the others make room", () => {
  const list = listOf(false, { sort: "title" });
  list.show(["a", "c"]);
  assert.equal(list.slides(), false, "a list that opens is simply there");
  list.show(["a", "b", "c"]);
  assert.deepEqual(list.mounts, ["a", "c", "b"]);
  assert.equal(list.entering(), 1);
  assert.equal(list.slides(), true);
  list.leave();
});

test("another order, chosen or come by itself, takes the old one's place in one change", () => {
  for (const next of [{ sort: "artist" }, { sort: "title", reorders: true }]) {
    const list = listOf(false, { sort: "title", reorders: true }, next.sort === "title");
    list.show(["a", "b", "c"]);
    const before = list.rows();
    list.show(["c", "b", "a"], next);
    assert.equal(list.order(), "abc", "whole until the change that swaps them");
    assert.deepEqual(list.mounts, ["a", "b", "c"]);
    act(() => ui.splice(0).forEach((run) => run()));
    assert.equal(list.order(), "cba");
    assert.equal(list.slides(), false);
    assert.deepEqual(list.mounts.slice(3), ["c", "b", "a"], "each is another row");
    assert.ok(list.rows().every((row) => !before.includes(row)));
    assert.equal(list.animated(), 6);
    list.leave();
  }
});

test("with Remove animations rows change at once", () => {
  const list = listOf(true, { sort: "title" });
  list.show(["a", "c"]);
  list.show(["a", "b", "c"]);
  assert.equal(list.slides(), false);
  assert.equal(list.entering(), 0);
  assert.equal(list.exits().length, 0);
  list.show(["c", "b", "a"], { sort: "artist" });
  assert.equal(list.order(), "cba");
  assert.equal(list.slides(), false);
  list.leave();
});

test("a list that follows no change keeps its rows bare", () => {
  const list = listOf(false, undefined);
  list.show(["a", "c"]);
  list.show(["a", "b", "c"]);
  assert.equal(list.slides(), false);
  assert.equal(list.entering(), 0);
  list.leave();
});

test("a list that keeps the reader's place slides only for changes below its first row in sight", () => {
  const list = listOf(false, { anchor: () => "c" });
  list.show(["a", "b", "c", "d", "e"]);
  list.show(["a", "c", "d", "e"]);
  assert.equal(list.slides(), false);
  list.show(["a", "c", "e"]);
  assert.equal(list.slides(), true);
  list.leave();
});

test("no row takes a touch as one order gives way to another, and the new ones are then seen for sure", async () => {
  // They stand unseen over the old ones: a tap on a song still in sight played another (#3358).
  const list = listOf(false, { sort: "title", reorders: true });
  list.show(["a", "b", "c"]);
  assert.deepEqual(list.touched(), [true, true, true]);
  const exits = list.exits();
  assert.equal(exits.length, 3);
  list.show(["c", "b", "a"], { sort: "artist" });
  assert.deepEqual(list.touched(), [false, false, false], "the list answers for the old rows");
  act(() => ui.splice(0).forEach((run) => run()));
  assert.equal(list.order(), "cba");
  const fades = exits.map((exit) => exit({}));
  for (const fade of fades) {
    assert.equal(fade.initialValues.opacity, 1);
    assert.equal(fade.animations.opacity.current, 1);
  }
  const entering = list.rows();
  assert.equal(list.animated(), 6);
  assert.deepEqual(list.touched(), [false, false, false]);
  list.draw();
  assert.deepEqual(list.touched(), [false, false, false]);
  assert.deepEqual(list.ownOpacity(), [0, 0, 0]);
  // The fade starts once the phone has drawn them.
  for (let frame = 0; frame < 3; frame++)
    act(() => [frames, ui].forEach((due) => due.splice(0).forEach((run) => run())));
  await act(async () => {
    scope.__waveTimingDone!(true);
    await new Promise((done) => setTimeout(done, 60));
  });
  assert.deepEqual(list.touched(), [true, true, true]);
  // Android can lose the last frame of an entrance: React takes them to full itself.
  assert.deepEqual(list.ownOpacity(), [1, 1, 1]);
  for (const fade of fades) {
    const opacity = fade.animations.opacity;
    assert.equal(opacity.onFrame(opacity), true);
    assert.equal(opacity.current, 0);
  }
  assert.ok(list.rows().every((row, index) => row === entering[index]));
  assert.equal(list.animated(), 6);
  list.leave();
});

test("rows of another order that come at once take touches at once", () => {
  const list = listOf(true, { sort: "title" });
  list.show(["a", "b"]);
  list.show(["b", "a"], { sort: "artist" });
  assert.deepEqual(list.touched(), [true, true]);
  list.leave();
});

test("a song that came in stays the same row as others come", () => {
  const list = listOf(false, { sort: "title" });
  list.show(["a", "c"]);
  list.show(["a", "b", "c"]);
  list.show(["a", "b", "c", "d"]);
  assert.deepEqual(list.mounts, ["a", "c", "b", "d"]);
  list.leave();
});

test("only a row that comes has an entrance: Android hides one with it until the UI thread answers", async () => {
  // A jump's new rows were unseen for that long on a list that stood empty (#3358).
  const list = listOf(false, { sort: "title", reorders: true });
  list.show(["a", "b"]);
  assert.equal(list.hidden(), 0);
  list.show(["b", "a"], { sort: "artist" });
  act(() => ui.splice(0).forEach((run) => run()));
  assert.equal(list.hidden(), 2);
  for (let frame = 0; frame < 3; frame++)
    act(() => [frames, ui].forEach((due) => due.splice(0).forEach((run) => run())));
  await act(async () => {
    scope.__waveTimingDone!(true);
    await new Promise((done) => setTimeout(done, 60));
  });
  listPassing.set(true);
  list.show(["b", "a", "c"], { sort: "artist" });
  assert.equal(list.hidden(), 2, "a row the list draws once the turn is over");
  listPassing.set(false);
  list.leave();

  const jumped = listOf(false, { sort: "title" });
  jumped.show(["a", "c"]);
  listPassing.set(true);
  jumped.show(["a", "b", "c"]);
  assert.equal(jumped.hidden(), 0);
  assert.equal(jumped.animated(), 3);
  listPassing.set(false);
  jumped.leave();
});
