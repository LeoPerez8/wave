import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useEffect, type ReactNode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubImports } from "../perf/renderHarness.ts";

import type { RowMotion } from "./useRowMotion.tsx";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const url = import.meta.resolve("./useRowMotion.tsx");
const phone = globalThis as { waveStill?: boolean };
const [{ useRowMotion }] = await loadWithStubs<[typeof import("./useRowMotion.tsx")]>([url], {
  ...nativeStubs(),
  ...stubImports(
    [url],
    /^(react$|@wave\/client\/externalStore|@\/motion\/keyframes|@wave\/core|\.\/rowChange|\.\/rowWalk|react-native-reanimated)/,
    {
      "@/lib/screenSight": { useScreenSight: "() => ({ visible: () => true })" },
      "@/motion/motionDuration": {
        useReducedMotion: "() => globalThis.waveStill === true",
        motionDuration: "(ms) => ms",
        timingConfig: "(duration) => ({ duration })",
      },
      "@/motion/MotionSlot": { enterContent: '() => "enters"' },
      "@/motion/rowTransition": { rowTransition: '() => "slides"' },
    },
  ),
});

const keyOf = (row: string) => row;
const isSong = () => true;
const sightOf = () => ({ top: 50, height: 250, rowHeight: 50 });

const listOf = (still: boolean, motion: RowMotion | undefined, inSight = true) => {
  phone.waveStill = still;
  const mounts: string[] = [];
  function Row({ id }: { id: string }) {
    useEffect(() => void mounts.push(id), [id]);
    return null;
  }
  function List({ rows, motion }: { rows: readonly string[]; motion: RowMotion | undefined }) {
    const moves = useRowMotion(rows, keyOf, motion, inSight ? { isSong, sightOf } : undefined);
    return rows.map((id) =>
      createElement(
        "cell",
        { key: id, slide: moves.slide },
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
    slides: () => view!.root.findAll((node) => node.props.slide)[0]?.props.slide({}) === "slides",
    entering: () =>
      view!.root.findAll((node) => node.type === "view" && node.props.entering).length,
    walking: () =>
      view!.root
        .findAll((node) => node.type === "view" && node.props.style?.animationName !== undefined)
        .map((node) => node.props.style.animationName["0%"].transform[0].translateY as number),
    fading: () =>
      view!.root.findAll(
        (node) => node.type === "view" && node.props.style?.animationName?.["0%"].opacity === 0,
      ).length,
    leave: () => act(() => view!.unmount()),
  };
};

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

test("a sort during a slide ends it, and only the rows that change place walk", () => {
  const list = listOf(false, { sort: "title" });
  list.show(["a", "c"]);
  list.show(["a", "b", "c"]);
  list.show(["c", "b", "a"], { sort: "artist" });
  assert.equal(list.slides(), false);
  assert.equal(list.entering(), 0);
  assert.deepEqual(list.walking(), [100, -100], "b keeps its place and is given nothing");
  list.leave();
});

test("a walk ends as plain rows, and a new order halfway replaces it", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const list = listOf(false, { sort: "title" });
  list.show(["a", "b", "c"]);
  assert.deepEqual(list.walking(), []);
  list.show(["c", "b", "a"], { sort: "artist" });
  act(() => t.mock.timers.tick(320));
  list.show(["a", "b", "c"], { sort: "title" });
  assert.deepEqual(list.walking().map(Math.round), [50, -50], "from where each one was");
  act(() => t.mock.timers.tick(320));
  assert.equal(list.walking().length, 2, "the first walk's end doesn't cut the second");
  act(() => t.mock.timers.tick(400));
  assert.deepEqual(list.walking(), []);
  assert.deepEqual(list.mounts, ["a", "b", "c"], "no row is drawn anew");
  list.leave();
});

test("a list that doesn't tell where its rows are fades in its new order", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const list = listOf(false, { sort: "following" }, false);
  list.show(["a", "b"]);
  assert.equal(list.fading(), 0);
  list.show(["c", "d"], { sort: "hidden" });
  assert.equal(list.fading(), 2);
  act(() => t.mock.timers.tick(1000));
  assert.equal(list.fading(), 0);
  list.leave();
});

test("with Remove animations rows change at once", () => {
  const list = listOf(true, { sort: "title" });
  list.show(["a", "c"]);
  list.show(["a", "b", "c"]);
  assert.equal(list.slides(), false);
  assert.equal(list.entering(), 0);
  list.show(["c", "b", "a"], { sort: "artist" });
  assert.deepEqual(list.walking(), []);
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
